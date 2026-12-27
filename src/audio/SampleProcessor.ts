/**
 * Pure TypeScript audio DSP utilities for Little Jam Studio Web:
 * - YIN / CMNDF pitch detection (with parabolic interpolation)
 * - Energy-based auto-trim silence detection (20 ms head / 50 ms tail, 0.15 s min)
 * - Normalized waveform peak extraction (72 bars by default)
 * - Click-free slicing with 4 ms cosine fade-in / fade-out
 * - 16-bit PCM RIFF WAV encoding & resilient decoding
 */

export const DEFAULT_ROOT_MIDI_NOTE = 60; // Middle C (C4)
export const MIN_PITCH_HZ = 65.0; // ~C2
export const MAX_PITCH_HZ = 1200.0; // ~D6
export const TARGET_PEAK_LINEAR = Math.pow(10, -1 / 20); // -1 dBFS (~0.89125)
export const AUTO_TRIM_HEAD_PAD_SEC = 0.02;
export const AUTO_TRIM_TAIL_PAD_SEC = 0.05;
export const AUTO_TRIM_MIN_LENGTH_SEC = 0.15;
export const SLICE_FADE_SEC = 0.004;

export interface PitchDetectionResult {
  /** Detected fundamental frequency in Hz, or null if the audio is unpitched/silent. */
  frequencyHz: number | null;
  /** Continuous MIDI root note (falls back cleanly to 60 = C4 when unpitched). */
  rootMidiNote: number;
  /** Confidence in [0, 1] (0 when unpitched/silent). */
  confidence: number;
}

export interface WindowPitchResult {
  frequencyHz: number;
  continuousMidi: number;
  midiNote: number;
  centsOffset: number;
  confidence: number;
  rms: number;
}

export interface YinWindowOptions {
  minHz?: number;
  maxHz?: number;
  yinThreshold?: number;
  minRms?: number;
}

export interface TrimBounds {
  startSec: number;
  endSec: number;
}

export interface ParsedWavPcm {
  channels: Float32Array[];
  sampleRate: number;
}

/** Converts a MIDI note number to equal-temperament frequency in Hz (A4 = 69 -> 440 Hz). */
export function midiToFrequency(midiNote: number): number {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

/** Converts frequency in Hz to continuous MIDI note number (440 Hz -> 69.0). */
export function frequencyToContinuousMidi(frequencyHz: number): number {
  return 69 + 12 * Math.log2(frequencyHz / 440);
}

function toFloat32(samples: Float32Array | number[]): Float32Array {
  if (samples instanceof Float32Array) {
    return samples;
  }
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/** Computes DC-removed RMS across a slice `[start, start + length)`. */
export function computeCenteredRms(
  samples: Float32Array,
  start = 0,
  length = samples.length - start
): number {
  const safeStart = Math.max(0, start);
  const safeLen = Math.min(length, samples.length - safeStart);
  if (safeLen <= 0) return 0;

  let sum = 0;
  for (let i = 0; i < safeLen; i++) {
    const v = samples[safeStart + i];
    if (Number.isFinite(v)) sum += v;
  }
  const mean = sum / safeLen;

  let sqSum = 0;
  for (let i = 0; i < safeLen; i++) {
    const v = samples[safeStart + i];
    const centered = (Number.isFinite(v) ? v : 0) - mean;
    sqSum += centered * centered;
  }
  return Math.sqrt(sqSum / safeLen);
}

/**
 * Single-window YIN / CMNDF pitch detector with parabolic interpolation.
 * Pure TypeScript; shared by both offline sample auto-tuning and live `MicPitchListener`.
 */
export function detectWindowPitchYin(
  samples: Float32Array,
  sampleRate: number,
  options: YinWindowOptions = {}
): WindowPitchResult | null {
  const n = samples.length;
  if (n < 256 || !Number.isFinite(sampleRate) || sampleRate < 8000) {
    return null;
  }

  const minHz = options.minHz ?? MIN_PITCH_HZ;
  const maxHz = options.maxHz ?? MAX_PITCH_HZ;
  const yinThreshold = options.yinThreshold ?? 0.15;
  const minRms = options.minRms ?? 0.008;

  const half = Math.floor(n / 2);
  const searchMinHz = Math.max(40, minHz * 0.94);
  const searchMaxHz = maxHz * 1.05;
  const tauMin = Math.max(2, Math.floor(sampleRate / searchMaxHz));
  const tauMax = Math.min(half - 1, Math.ceil(sampleRate / searchMinHz));
  if (tauMax <= tauMin + 2) {
    return null;
  }

  // 1. Remove DC offset and measure RMS
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if (Number.isFinite(v)) mean += v;
  }
  mean /= n;

  const centered = new Float32Array(n);
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    const c = (Number.isFinite(v) ? v : 0) - mean;
    centered[i] = c;
    sqSum += c * c;
  }
  const rms = Math.sqrt(sqSum / n);
  if (!Number.isFinite(rms) || rms < minRms) {
    return null;
  }

  // 2. Difference function d(tau) & Cumulative Mean Normalized Difference Function (CMNDF)
  const diff = new Float32Array(tauMax + 1);
  const cmndf = new Float32Array(tauMax + 1);
  cmndf[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < half; j++) {
      const delta = centered[j] - centered[j + tau];
      sum += delta * delta;
    }
    diff[tau] = sum;
    runningSum += sum;
    cmndf[tau] = runningSum > 1e-12 ? (sum * tau) / runningSum : 1;
  }

  // 3. Absolute threshold search: first valley dipping below yinThreshold
  //    (prevents octave-down subharmonic lock)
  let bestTau = -1;
  let tau = tauMin;
  while (tau <= tauMax) {
    if (cmndf[tau] < yinThreshold) {
      while (tau + 1 <= tauMax && cmndf[tau + 1] < cmndf[tau]) {
        tau += 1;
      }
      bestTau = tau;
      break;
    }
    tau += 1;
  }

  if (bestTau < 0) {
    return null;
  }

  const dipValue = cmndf[bestTau];

  // 4. Parabolic interpolation on raw d(tau) around bestTau for sub-cent precision
  let refinedTau = bestTau;
  if (bestTau > 1 && bestTau < tauMax) {
    const s0 = diff[bestTau - 1];
    const s1 = diff[bestTau];
    const s2 = diff[bestTau + 1];
    const denom = 2 * (s0 + s2 - 2 * s1);
    if (denom > 1e-12) {
      const shift = Math.min(Math.max((s0 - s2) / denom, -0.5), 0.5);
      refinedTau = bestTau + shift;
    }
  }

  if (refinedTau <= 0) {
    return null;
  }

  const frequencyHz = sampleRate / refinedTau;
  if (
    !Number.isFinite(frequencyHz) ||
    frequencyHz < minHz * 0.985 ||
    frequencyHz > maxHz * 1.015
  ) {
    return null;
  }

  const clampedHz = Math.min(Math.max(frequencyHz, minHz), maxHz);
  const continuousMidi = frequencyToContinuousMidi(clampedHz);
  const midiNote = Math.min(Math.max(Math.round(continuousMidi), 0), 127);
  const centsOffset = (continuousMidi - midiNote) * 100;
  const confidence = Math.min(Math.max(1 - dipValue, 0), 1);

  return {
    frequencyHz: clampedHz,
    continuousMidi,
    midiNote,
    centsOffset,
    confidence,
    rms,
  };
}

/**
 * Multi-window YIN pitch detector for recorded custom samples.
 * Analyzes the loudest steady portion of the recording, clamps to ~65–1200 Hz,
 * and falls back cleanly to `rootMidiNote = 60` (C4) when unpitched (e.g. a roar or clap).
 */
export function detectPitchHz(
  samples: Float32Array | number[],
  sampleRate: number
): PitchDetectionResult {
  const fallback: PitchDetectionResult = {
    frequencyHz: null,
    rootMidiNote: DEFAULT_ROOT_MIDI_NOTE,
    confidence: 0,
  };

  const data = toFloat32(samples);
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || data.length < 512) {
    return fallback;
  }

  // Ensure half-window covers lowest target pitch (65 Hz) with parabolic margin
  const neededHalf = Math.ceil(sampleRate / (MIN_PITCH_HZ * 0.9)) + 8;
  const windowSize = neededHalf * 2 <= 2048 ? 2048 : 4096;
  const hopSize = 512;

  // Short-buffer single-window path
  if (data.length < windowSize) {
    const single = detectWindowPitchYin(data, sampleRate, {
      minHz: MIN_PITCH_HZ,
      maxHz: MAX_PITCH_HZ,
      yinThreshold: 0.15,
      minRms: 0.012,
    });
    if (!single || single.confidence < 0.8) {
      return fallback;
    }
    return {
      frequencyHz: single.frequencyHz,
      rootMidiNote: single.continuousMidi,
      confidence: single.confidence,
    };
  }

  // 1. Measure RMS across overlapping windows to focus on the loudest steady body
  const windowStarts: number[] = [];
  const windowRms: number[] = [];
  let maxRms = 0;

  for (let offset = 0; offset + windowSize <= data.length; offset += hopSize) {
    const rms = computeCenteredRms(data, offset, windowSize);
    windowStarts.push(offset);
    windowRms.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.012) {
    return fallback;
  }

  const loudFloor = maxRms * 0.35;
  const loudStarts: number[] = [];
  for (let i = 0; i < windowStarts.length; i++) {
    if (windowRms[i] >= loudFloor) {
      loudStarts.push(windowStarts[i]);
    }
  }
  if (loudStarts.length === 0) {
    return fallback;
  }

  // Cap analyzed loud windows to 28 evenly spaced frames so long 10s recordings stay instant (<15 ms)
  const maxFramesToAnalyze = 28;
  const selectedStarts: number[] = [];
  if (loudStarts.length <= maxFramesToAnalyze) {
    selectedStarts.push(...loudStarts);
  } else {
    for (let i = 0; i < maxFramesToAnalyze; i++) {
      const idx = Math.floor((i * (loudStarts.length - 1)) / (maxFramesToAnalyze - 1));
      selectedStarts.push(loudStarts[idx]);
    }
  }

  const detections: WindowPitchResult[] = [];
  for (const start of selectedStarts) {
    const slice = data.subarray(start, start + windowSize);
    const frame = detectWindowPitchYin(slice, sampleRate, {
      minHz: MIN_PITCH_HZ,
      maxHz: MAX_PITCH_HZ,
      yinThreshold: 0.15,
      minRms: 0.008,
    });
    if (frame && frame.confidence >= 0.8) {
      detections.push(frame);
    }
  }

  if (detections.length === 0) {
    return fallback;
  }

  // Unpitched/noisy signals (claps, roars, white noise) may trigger a stray frame; require consensus
  if (
    selectedStarts.length >= 3 &&
    detections.length < Math.max(2, Math.floor(selectedStarts.length / 3))
  ) {
    return fallback;
  }

  const sortedMidis = detections.map((d) => d.continuousMidi).sort((a, b) => a - b);
  const medianMidi = sortedMidis[Math.floor(sortedMidis.length / 2)];
  const inliers = detections.filter(
    (d) => Math.abs(d.continuousMidi - medianMidi) <= 0.75
  );

  const minRequiredInliers =
    selectedStarts.length >= 3 ? Math.max(2, Math.floor(detections.length / 2)) : 1;
  if (inliers.length < minRequiredInliers) {
    return fallback;
  }
  if (inliers.length === 1 && inliers[0].confidence < 0.9) {
    return fallback;
  }

  let weightedMidiSum = 0;
  let weightTotal = 0;
  let confidenceSum = 0;

  for (const frame of inliers) {
    const w = frame.rms * frame.confidence;
    weightedMidiSum += frame.continuousMidi * w;
    weightTotal += w;
    confidenceSum += frame.confidence;
  }

  const rootMidiNote = weightTotal > 0 ? weightedMidiSum / weightTotal : medianMidi;
  const frequencyHz = Math.min(
    Math.max(midiToFrequency(rootMidiNote), MIN_PITCH_HZ),
    MAX_PITCH_HZ
  );
  const confidence = Math.min(Math.max(confidenceSum / inliers.length, 0), 1);

  return {
    frequencyHz,
    rootMidiNote,
    confidence,
  };
}

/**
 * Finds the loudest contiguous sound region in mono audio, adding 20 ms head
 * and 50 ms tail padding and enforcing a minimum trimmed length of 0.15 s.
 */
export function autoTrimBounds(
  samples: Float32Array | number[],
  sampleRate: number
): TrimBounds {
  const data = toFloat32(samples);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || data.length === 0) {
    return { startSec: 0, endSec: 0 };
  }

  const duration = data.length / sampleRate;
  if (duration <= AUTO_TRIM_MIN_LENGTH_SEC) {
    return { startSec: 0, endSec: duration };
  }

  // Remove DC offset on a scratch copy so bias never fools silence detection
  let mean = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (Number.isFinite(v)) mean += v;
  }
  mean /= data.length;

  const windowSec = 0.01; // 10 ms windows for crisp edge tracking
  const windowFrames = Math.max(64, Math.round(windowSec * sampleRate));
  const windowCount = Math.max(1, Math.ceil(data.length / windowFrames));
  const rmsValues = new Float32Array(windowCount);

  let maxRms = 0;
  let peakIndex = 0;
  for (let w = 0; w < windowCount; w++) {
    const start = w * windowFrames;
    const end = Math.min(data.length, start + windowFrames);
    let sq = 0;
    for (let i = start; i < end; i++) {
      const v = (Number.isFinite(data[i]) ? data[i] : 0) - mean;
      sq += v * v;
    }
    const rms = end > start ? Math.sqrt(sq / (end - start)) : 0;
    rmsValues[w] = rms;
    if (rms > maxRms) {
      maxRms = rms;
      peakIndex = w;
    }
  }

  if (maxRms < 0.004) {
    return { startSec: 0, endSec: duration };
  }

  const threshold = Math.max(maxRms * 0.12, 0.005);
  const maxBridgeWindows = 16; // bridge brief 160 ms pauses inside one phrase/meow

  let left = peakIndex;
  let quietRun = 0;
  for (let cursor = peakIndex - 1; cursor >= 0; cursor--) {
    if (rmsValues[cursor] >= threshold) {
      left = cursor;
      quietRun = 0;
    } else {
      quietRun += 1;
      if (quietRun > maxBridgeWindows) break;
    }
  }

  let right = peakIndex;
  quietRun = 0;
  for (let cursor = peakIndex + 1; cursor < windowCount; cursor++) {
    if (rmsValues[cursor] >= threshold) {
      right = cursor;
      quietRun = 0;
    } else {
      quietRun += 1;
      if (quietRun > maxBridgeWindows) break;
    }
  }

  // Refine exact first and last active sample within the detected region
  const regionSampleStart = left * windowFrames;
  const regionSampleEnd = Math.min(data.length, (right + 1) * windowFrames);
  let regionPeak = 0;
  for (let i = regionSampleStart; i < regionSampleEnd; i++) {
    const mag = Math.abs((Number.isFinite(data[i]) ? data[i] : 0) - mean);
    if (mag > regionPeak) regionPeak = mag;
  }

  const sampleThreshold = Math.max(Math.min(regionPeak * 0.04, 0.015), 0.003);
  let firstActive = regionSampleStart;
  for (let i = regionSampleStart; i < regionSampleEnd; i++) {
    if (Math.abs((Number.isFinite(data[i]) ? data[i] : 0) - mean) >= sampleThreshold) {
      firstActive = i;
      break;
    }
  }
  let lastActive = regionSampleEnd - 1;
  for (let i = regionSampleEnd - 1; i >= firstActive; i--) {
    if (Math.abs((Number.isFinite(data[i]) ? data[i] : 0) - mean) >= sampleThreshold) {
      lastActive = i;
      break;
    }
  }

  let startSec = Math.max(0, firstActive / sampleRate - AUTO_TRIM_HEAD_PAD_SEC);
  let endSec = Math.min(duration, (lastActive + 1) / sampleRate + AUTO_TRIM_TAIL_PAD_SEC);

  if (endSec - startSec < AUTO_TRIM_MIN_LENGTH_SEC) {
    const mid = 0.5 * (startSec + endSec);
    startSec = Math.max(0, mid - AUTO_TRIM_MIN_LENGTH_SEC * 0.5);
    endSec = Math.min(duration, startSec + AUTO_TRIM_MIN_LENGTH_SEC);
    startSec = Math.max(0, endSec - AUTO_TRIM_MIN_LENGTH_SEC);
  }

  return { startSec, endSec };
}

/**
 * Extracts `barCount` normalized peak amplitude bars in `[0, 1]` for waveform editors.
 */
export function extractWaveformPeaks(
  samples: Float32Array | number[],
  barCount = 72
): number[] {
  const count = Math.max(1, Math.round(barCount));
  const data = toFloat32(samples);
  if (data.length === 0) {
    return Array.from({ length: count }, () => 0);
  }

  const rawPeaks = new Float32Array(count);
  let globalMax = 0;
  const total = data.length;

  for (let idx = 0; idx < count; idx++) {
    const start = Math.floor((idx * total) / count);
    const nextStart = Math.floor(((idx + 1) * total) / count);
    const end = Math.min(total, Math.max(start + 1, nextStart));
    let peak = 0;
    for (let i = start; i < end; i++) {
      const mag = Math.abs(data[i]);
      if (Number.isFinite(mag) && mag > peak) {
        peak = mag;
      }
    }
    rawPeaks[idx] = peak;
    if (peak > globalMax) globalMax = peak;
  }

  if (globalMax <= 1e-6) {
    return Array.from({ length: count }, () => 0);
  }

  const result = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const norm = Math.min(Math.max(rawPeaks[i] / globalMax, 0), 1);
    result[i] = norm > 0 ? Math.min(1, Math.pow(norm, 0.72)) : 0;
  }
  return result;
}

/**
 * Slices `[startSec, endSec]` from mono PCM samples and applies a soft 4 ms cosine
 * fade-in and fade-out to guarantee click-free edges.
 */
export function sliceFloat32(
  samples: Float32Array | number[],
  sampleRate: number,
  startSec: number,
  endSec: number
): Float32Array {
  const data = toFloat32(samples);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || data.length === 0) {
    return new Float32Array(0);
  }

  const totalDuration = data.length / sampleRate;
  const clampedStart = Math.min(Math.max(0, startSec), totalDuration);
  const clampedEnd = Math.min(Math.max(clampedStart, endSec), totalDuration);

  const startIdx = Math.min(Math.max(0, Math.floor(clampedStart * sampleRate)), data.length);
  const endIdx = Math.min(
    Math.max(startIdx, Math.ceil(clampedEnd * sampleRate)),
    data.length
  );

  const length = endIdx - startIdx;
  if (length <= 0) {
    return new Float32Array(0);
  }

  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const v = data[startIdx + i];
    out[i] = Number.isFinite(v) ? v : 0;
  }

  // Apply 4 ms cosine fade-in and fade-out so edges are strictly click-free
  const fadeFrames = Math.min(
    Math.round(SLICE_FADE_SEC * sampleRate),
    Math.floor(length / 2)
  );
  if (fadeFrames > 0) {
    for (let i = 0; i < fadeFrames; i++) {
      const t = i / fadeFrames;
      const gain = 0.5 - 0.5 * Math.cos(Math.PI * t);
      out[i] *= gain;
      out[length - 1 - i] *= gain;
    }
  }

  return out;
}

/**
 * Removes DC offset and normalizes peak amplitude to `-1 dBFS` (~0.89125).
 * Returns a new `Float32Array` (or all zeros if near-silent).
 */
export function normalizeAudio(
  samples: Float32Array,
  targetPeak = TARGET_PEAK_LINEAR
): Float32Array {
  const out = new Float32Array(samples.length);
  if (samples.length === 0) return out;

  let mean = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    if (Number.isFinite(v)) mean += v;
  }
  mean /= samples.length;

  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = (Number.isFinite(samples[i]) ? samples[i] : 0) - mean;
    out[i] = v;
    const mag = Math.abs(v);
    if (mag > peak) peak = mag;
  }

  if (peak <= 1e-6) {
    return out;
  }

  const scale = targetPeak / peak;
  for (let i = 0; i < out.length; i++) {
    out[i] *= scale;
  }
  return out;
}

/**
 * Cleans up a Silly Parrot Quick Record clip: trims silence around the voice so it lands
 * right on the beat, applies gentle makeup gain (max 6x) + 5 ms fade-in / 15 ms fade-out.
 * Returns null if the recording is effectively silent.
 */
export function trimQuickVoice(
  rawSamples: Float32Array,
  sampleRate: number,
  maxSeconds: number
): Float32Array | null {
  if (rawSamples.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return null;
  }

  const maxFrames = Math.max(1, Math.round(maxSeconds * sampleRate));
  const length = Math.min(rawSamples.length, maxFrames);
  const voice = new Float32Array(length);

  let mean = 0;
  for (let i = 0; i < length; i++) {
    const v = rawSamples[i];
    if (Number.isFinite(v)) mean += v;
  }
  mean /= length;

  let peak = 0;
  for (let i = 0; i < length; i++) {
    const v = (Number.isFinite(rawSamples[i]) ? rawSamples[i] : 0) - mean;
    voice[i] = v;
    const mag = Math.abs(v);
    if (mag > peak) peak = mag;
  }

  if (peak < 0.004) {
    return null;
  }

  const leadThresh = Math.max(peak * 0.06, 0.003);
  const trailThresh = Math.max(peak * 0.02, 0.002);

  let first = -1;
  for (let i = 0; i < length; i++) {
    if (Math.abs(voice[i]) >= leadThresh) {
      first = i;
      break;
    }
  }
  let last = -1;
  for (let i = length - 1; i >= 0; i--) {
    if (Math.abs(voice[i]) >= trailThresh) {
      last = i;
      break;
    }
  }
  if (first < 0 || last < first) {
    return null;
  }

  const fadeIn = Math.round(0.005 * sampleRate);
  const fadeOut = Math.round(0.015 * sampleRate);
  const start = Math.max(0, first - fadeIn);
  const end = Math.min(length, last + fadeOut + 1, start + maxFrames);
  const minFrames = Math.round(0.04 * sampleRate);
  if (end - start < minFrames) {
    return null;
  }

  const gain = Math.min(0.85 / peak, 6);
  const trimmed = new Float32Array(end - start);
  for (let i = 0; i < trimmed.length; i++) {
    const x = voice[start + i] * gain;
    // Soft clip safety net
    trimmed[i] = Math.abs(x) <= 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((Math.abs(x) - 0.85) * 5));
  }

  const inFrames = Math.min(fadeIn, Math.floor(trimmed.length / 2));
  for (let i = 0; i < inFrames; i++) {
    trimmed[i] *= i / inFrames;
  }
  const outFrames = Math.min(fadeOut, Math.floor(trimmed.length / 2));
  for (let i = 0; i < outFrames; i++) {
    trimmed[trimmed.length - 1 - i] *= i / outFrames;
  }

  return trimmed;
}

/**
 * Computes clean sustain-loop boundaries (`15%..85%`) inside a sample duration.
 */
export function computeLoopBoundsSec(durationSec: number): {
  loopStart: number;
  loopEnd: number;
} {
  if (!Number.isFinite(durationSec) || durationSec <= 0.05) {
    return { loopStart: 0, loopEnd: Math.max(0, durationSec) };
  }
  const loopStart = durationSec * 0.15;
  const loopEnd = durationSec * 0.85;
  if (loopEnd - loopStart >= 0.03) {
    return { loopStart, loopEnd };
  }
  return { loopStart: 0, loopEnd: durationSec };
}

/**
 * Encodes multi-channel Float32 PCM into a standard 16-bit signed PCM RIFF WAVE `ArrayBuffer`.
 */
export function encodeWavBuffer(
  channels: Float32Array[],
  sampleRate: number
): ArrayBuffer {
  const numChannels = Math.max(1, channels.length);
  const safeRate = Math.max(8000, Math.round(sampleRate || 44100));
  const frameCount =
    channels.length > 0
      ? Math.max(...channels.map((ch) => ch.length))
      : 0;

  const bytesPerSample = 2; // 16-bit signed PCM
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = safeRate * blockAlign;
  const dataByteLength = frameCount * blockAlign;
  const totalByteLength = 44 + dataByteLength;

  const buffer = new ArrayBuffer(totalByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');

  // fmt sub-chunk
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample = 16

  // data sub-chunk
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  // Interleaved 16-bit little-endian samples
  let offset = 44;
  for (let frame = 0; frame < frameCount; frame++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const channelData = channels[ch];
      const raw = channelData && frame < channelData.length ? channelData[frame] : 0;
      const sample = Number.isFinite(raw) ? Math.min(Math.max(raw, -1), 1) : 0;
      const int16 =
        sample < 0
          ? Math.max(-32768, Math.round(sample * 32768))
          : Math.min(32767, Math.round(sample * 32767));
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return buffer;
}

/**
 * Encodes multi-channel Float32 PCM into a valid 16-bit PCM RIFF WAV `Blob`.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const arrayBuffer = encodeWavBuffer(channels, sampleRate);
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Lightweight pure-JS RIFF PCM WAV parser (supports 16-bit PCM and 32-bit IEEE float WAVs).
 * Used as a fast fallback when decoding WAVs in environments where `decodeAudioData` is limited.
 */
export function parseWavPcm(arrayBuffer: ArrayBuffer): ParsedWavPcm | null {
  if (arrayBuffer.byteLength < 44) return null;
  const view = new DataView(arrayBuffer);

  const readAscii = (offset: number, len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(view.getUint8(offset + i));
    }
    return out;
  };

  if (readAscii(0, 4) !== 'RIFF' || readAscii(8, 4) !== 'WAVE') {
    return null;
  }

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let cursor = 12;
  while (cursor + 8 <= arrayBuffer.byteLength) {
    const chunkId = readAscii(cursor, 4);
    const chunkSize = view.getUint32(cursor + 4, true);
    const bodyStart = cursor + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && bodyStart + 16 <= arrayBuffer.byteLength) {
      audioFormat = view.getUint16(bodyStart, true);
      numChannels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, arrayBuffer.byteLength - bodyStart);
      break;
    }

    // RIFF chunks are word-aligned (even byte boundaries)
    cursor = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (
    dataOffset < 0 ||
    numChannels <= 0 ||
    sampleRate <= 0 ||
    (audioFormat !== 1 && audioFormat !== 3)
  ) {
    return null;
  }

  const bytesPerSample = bitsPerSample / 8;
  if (bytesPerSample !== 2 && bytesPerSample !== 4) {
    return null;
  }

  const frameCount = Math.floor(dataSize / (numChannels * bytesPerSample));
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frameCount));

  let offset = dataOffset;
  for (let frame = 0; frame < frameCount; frame++) {
    for (let ch = 0; ch < numChannels; ch++) {
      if (audioFormat === 1 && bitsPerSample === 16) {
        channels[ch][frame] = view.getInt16(offset, true) / 32768;
      } else if (audioFormat === 3 && bitsPerSample === 32) {
        channels[ch][frame] = view.getFloat32(offset, true);
      } else if (audioFormat === 1 && bitsPerSample === 32) {
        channels[ch][frame] = view.getInt32(offset, true) / 2147483648;
      }
      offset += bytesPerSample;
    }
  }

  return { channels, sampleRate };
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

function isAudioBuffer(value: unknown): value is AudioBuffer {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as AudioBuffer).getChannelData === 'function' &&
    typeof (value as AudioBuffer).sampleRate === 'number' &&
    typeof (value as AudioBuffer).length === 'number'
  );
}

/**
 * Decodes a `Blob`, `ArrayBuffer`, or existing `AudioBuffer` into an `AudioBuffer`
 * compatible with `ctx` (live `AudioContext` or `OfflineAudioContext`).
 * Copies the `ArrayBuffer` before decoding (Safari detaches buffers in `decodeAudioData`)
 * and falls back cleanly to pure-JS WAV parsing if needed.
 */
export async function decodeWavOrAudio(
  ctx: BaseAudioContext,
  data: Blob | ArrayBuffer | AudioBuffer
): Promise<AudioBuffer> {
  if (isAudioBuffer(data)) {
    return data;
  }

  const rawBuffer = data instanceof ArrayBuffer ? data : await blobToArrayBuffer(data);

  // Try native Web Audio decode first on a detached-safe copy
  if (typeof ctx.decodeAudioData === 'function') {
    try {
      const copy = rawBuffer.slice(0);
      return await new Promise<AudioBuffer>((resolve, reject) => {
        const maybePromise = ctx.decodeAudioData(
          copy,
          (decoded) => resolve(decoded),
          (err) => reject(err ?? new Error('decodeAudioData failed'))
        );
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      });
    } catch {
      // Fall through to pure-JS WAV decoder below
    }
  }

  const parsed = parseWavPcm(rawBuffer);
  if (parsed && parsed.channels.length > 0 && parsed.channels[0].length > 0) {
    const audioBuffer = ctx.createBuffer(
      parsed.channels.length,
      parsed.channels[0].length,
      parsed.sampleRate
    );
    for (let ch = 0; ch < parsed.channels.length; ch++) {
      audioBuffer.copyToChannel(new Float32Array(parsed.channels[ch]), ch);
    }
    return audioBuffer;
  }

  throw new Error('Unable to decode audio data');
}
