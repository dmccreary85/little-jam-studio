import { freqToMidi } from '../core/theme';

export const MIN_EDITOR_TRIM_SEC = 0.15;
export const ALLOWED_SAMPLE_DURATIONS = [2, 4, 6, 10] as const;
export const DEFAULT_WAVEFORM_BARS = 72;

export interface DecodedMonoAudio {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
}

export interface PitchAnalysisResult {
  detectedPitchHz: number | null;
  rootMidiNote: number;
}

export interface TrimSliceResult {
  blob: Blob;
  durationSec: number;
  detectedPitchHz: number | null;
  rootMidiNote: number;
  waveformBars: number[];
}

export function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0.00s';
  return `${sec.toFixed(2)}s`;
}

/**
 * Pure PCM RIFF WAV decoder (16-bit / 8-bit / 32-bit float mono or stereo)
 * so waveform loading works synchronously & reliably without needing an unlocked AudioContext.
 */
function tryDecodePcmWav(buffer: ArrayBuffer): DecodedMonoAudio | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);

  const riff = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  const wave = String.fromCharCode(
    view.getUint8(8),
    view.getUint8(9),
    view.getUint8(10),
    view.getUint8(11)
  );
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 44100;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ' && chunkStart + 16 <= buffer.byteLength) {
      audioFormat = view.getUint16(chunkStart, true);
      numChannels = Math.max(1, view.getUint16(chunkStart + 2, true));
      sampleRate = Math.max(8000, view.getUint32(chunkStart + 4, true));
      bitsPerSample = view.getUint16(chunkStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = chunkStart;
      dataSize = Math.min(chunkSize, buffer.byteLength - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) return null;
  if (audioFormat !== 1 && audioFormat !== 3) return null;

  const bytesPerSample = bitsPerSample / 8;
  const frameStride = bytesPerSample * numChannels;
  if (frameStride <= 0) return null;

  const frameCount = Math.floor(dataSize / frameStride);
  if (frameCount <= 0) return null;

  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    const framePos = dataOffset + i * frameStride;
    for (let ch = 0; ch < numChannels; ch++) {
      const pos = framePos + ch * bytesPerSample;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += view.getFloat32(pos, true);
      } else if (bitsPerSample === 16) {
        sum += view.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 8) {
        sum += (view.getUint8(pos) - 128) / 128;
      } else if (bitsPerSample === 24) {
        const b0 = view.getUint8(pos);
        const b1 = view.getUint8(pos + 1);
        const b2 = view.getUint8(pos + 2);
        let val = (b2 << 16) | (b1 << 8) | b0;
        if (val & 0x800000) val |= ~0xffffff;
        sum += val / 8388608;
      }
    }
    mono[i] = sum / numChannels;
  }

  return {
    samples: mono,
    sampleRate,
    durationSec: frameCount / sampleRate,
  };
}

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () =>
      reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Decodes any audio Blob (WAV directly, or WebM/MP4/Ogg via Web Audio) into mono Float32 PCM.
 */
export async function decodeAudioBlobToMono(
  blob: Blob
): Promise<DecodedMonoAudio | null> {
  try {
    const arrayBuffer = await readBlobArrayBuffer(blob);
    const directWav = tryDecodePcmWav(arrayBuffer);
    if (directWav) return directWav;

    const AudioCtx =
      globalThis.AudioContext ||
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const frameCount = decoded.length;
      const mono = new Float32Array(frameCount);
      const chCount = decoded.numberOfChannels;
      for (let ch = 0; ch < chCount; ch++) {
        const chData = decoded.getChannelData(ch);
        for (let i = 0; i < frameCount; i++) {
          mono[i] += chData[i] / chCount;
        }
      }
      return {
        samples: mono,
        sampleRate: decoded.sampleRate,
        durationSec: decoded.duration,
      };
    } finally {
      void ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

/**
 * Extracts normalized 0..1 waveform bars for the 72-bar trim editor canvas.
 */
export function extractWaveformBars(
  samples: Float32Array,
  barCount = DEFAULT_WAVEFORM_BARS
): number[] {
  const count = Math.max(8, barCount);
  if (samples.length === 0) {
    return Array.from({ length: count }, () => 0.1);
  }

  const rawPeaks = new Float32Array(count);
  let maxPeak = 0.0001;
  const step = samples.length / count;

  for (let b = 0; b < count; b++) {
    const start = Math.floor(b * step);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((b + 1) * step)));
    let peak = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    rawPeaks[b] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  return Array.from(rawPeaks, (p) => {
    const norm = Math.min(1, p / maxPeak);
    return Math.max(0.08, Math.pow(norm, 0.72));
  });
}

/**
 * Finds the loud musical region of a sample with 20ms head / 50ms tail padding.
 */
export function computeAutoTrimBounds(
  samples: Float32Array,
  sampleRate: number
): { startSec: number; endSec: number } {
  const totalSec = samples.length / Math.max(1, sampleRate);
  if (totalSec <= MIN_EDITOR_TRIM_SEC || samples.length === 0) {
    return { startSec: 0, endSec: Math.max(0, totalSec) };
  }

  let globalPeak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > globalPeak) globalPeak = a;
  }
  if (globalPeak < 0.01) {
    return { startSec: 0, endSec: totalSec };
  }

  const threshold = Math.max(0.015, globalPeak * 0.09);
  const windowSize = Math.max(64, Math.floor(sampleRate * 0.01));
  let firstActive = -1;
  let lastActive = -1;

  for (let i = 0; i < samples.length; i += windowSize) {
    const end = Math.min(samples.length, i + windowSize);
    let localPeak = 0;
    for (let j = i; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > localPeak) localPeak = a;
    }
    if (localPeak >= threshold) {
      if (firstActive < 0) firstActive = i;
      lastActive = end;
    }
  }

  if (firstActive < 0 || lastActive <= firstActive) {
    return { startSec: 0, endSec: totalSec };
  }

  let startSec = Math.max(0, firstActive / sampleRate - 0.02);
  let endSec = Math.min(totalSec, lastActive / sampleRate + 0.05);

  if (endSec - startSec < MIN_EDITOR_TRIM_SEC) {
    const center = (startSec + endSec) * 0.5;
    startSec = Math.max(0, center - MIN_EDITOR_TRIM_SEC * 0.5);
    endSec = Math.min(totalSec, startSec + MIN_EDITOR_TRIM_SEC);
    startSec = Math.max(0, endSec - MIN_EDITOR_TRIM_SEC);
  }

  return { startSec, endSec };
}

/**
 * Lightweight YIN-inspired pitch estimator for re-trimmed custom samples.
 * Returns `rootMidiNote = 60` (Middle C) and `detectedPitchHz = null` for unpitched noises.
 */
export function detectPitchSimple(
  samples: Float32Array,
  sampleRate: number
): PitchAnalysisResult {
  const windowSize = Math.min(2048, samples.length);
  if (windowSize < 512) {
    return { detectedPitchHz: null, rootMidiNote: 60 };
  }

  // Pick loudest frame inside the clip
  let bestStart = 0;
  let bestEnergy = 0;
  const hop = Math.max(256, Math.floor(windowSize / 2));
  for (let start = 0; start + windowSize <= samples.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < windowSize; i++) {
      const s = samples[start + i];
      energy += s * s;
    }
    if (energy > bestEnergy) {
      bestEnergy = energy;
      bestStart = start;
    }
  }

  const rms = Math.sqrt(bestEnergy / windowSize);
  if (rms < 0.015) {
    return { detectedPitchHz: null, rootMidiNote: 60 };
  }

  const minLag = Math.max(2, Math.floor(sampleRate / 1100));
  const maxLag = Math.min(Math.floor(windowSize / 2) - 1, Math.floor(sampleRate / 65));
  if (maxLag <= minLag) {
    return { detectedPitchHz: null, rootMidiNote: 60 };
  }

  const diff = new Float32Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < maxLag; i++) {
      const d = samples[bestStart + i] - samples[bestStart + i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmnd = new Float32Array(maxLag + 1);
  cmnd[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    cmnd[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  let bestTau = -1;
  let bestVal = 1;
  const yinThreshold = 0.22;
  for (let tau = minLag; tau <= maxLag; tau++) {
    if (cmnd[tau] < yinThreshold) {
      while (tau + 1 <= maxLag && cmnd[tau + 1] < cmnd[tau]) {
        tau += 1;
      }
      bestTau = tau;
      bestVal = cmnd[tau];
      break;
    }
    if (cmnd[tau] < bestVal) {
      bestVal = cmnd[tau];
      bestTau = tau;
    }
  }

  if (bestTau <= 0 || bestVal > 0.35) {
    return { detectedPitchHz: null, rootMidiNote: 60 };
  }

  const freqHz = sampleRate / bestTau;
  if (!Number.isFinite(freqHz) || freqHz < 65 || freqHz > 1100) {
    return { detectedPitchHz: null, rootMidiNote: 60 };
  }

  const midi = Math.min(84, Math.max(36, Math.round(freqToMidi(freqHz))));
  return { detectedPitchHz: freqHz, rootMidiNote: midi };
}

/**
 * Encodes mono Float32 PCM samples as a valid 16-bit RIFF WAV Blob.
 */
export function encodeMonoWavBlob(
  samples: Float32Array,
  sampleRate: number
): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataByteLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(
      offset,
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff),
      true
    );
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Slices mono PCM between [startSec, endSec], normalizes gently, applies click-free 4ms fades,
 * re-analyzes pitch, and returns a ready-to-play WAV Blob.
 */
export function sliceAndEncodeWav(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number
): TrimSliceResult {
  const safeRate = Math.max(8000, sampleRate);
  const startIdx = Math.max(0, Math.min(samples.length - 1, Math.floor(startSec * safeRate)));
  const minFrames = Math.max(64, Math.floor(MIN_EDITOR_TRIM_SEC * safeRate));
  const rawEndIdx = Math.min(samples.length, Math.ceil(endSec * safeRate));
  const endIdx = Math.min(samples.length, Math.max(startIdx + minFrames, rawEndIdx));
  const length = Math.max(1, endIdx - startIdx);

  const sliced = new Float32Array(length);
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const v = samples[startIdx + i] ?? 0;
    sliced[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }

  // Gentle loudness normalization so quiet kid whispers still play clearly
  if (peak > 0.005 && peak < 0.85) {
    const gain = Math.min(4.0, 0.88 / peak);
    for (let i = 0; i < length; i++) {
      sliced[i] = Math.max(-0.98, Math.min(0.98, sliced[i] * gain));
    }
  }

  // 4ms fade-in & fade-out for click-free playback
  const fadeFrames = Math.min(Math.floor(safeRate * 0.004), Math.floor(length / 4));
  for (let i = 0; i < fadeFrames; i++) {
    const env = i / Math.max(1, fadeFrames);
    sliced[i] *= env;
    sliced[length - 1 - i] *= env;
  }

  const pitch = detectPitchSimple(sliced, safeRate);
  const blob = encodeMonoWavBlob(sliced, safeRate);

  return {
    blob,
    durationSec: length / safeRate,
    detectedPitchHz: pitch.detectedPitchHz,
    rootMidiNote: pitch.rootMidiNote,
    waveformBars: extractWaveformBars(sliced),
  };
}
