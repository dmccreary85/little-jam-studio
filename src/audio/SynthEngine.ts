import type {
  BandMember,
  BandVibe,
  DrumLane,
  MasterFxSettings,
  SynthVoice,
} from '../core/types';
import { computeLoopBoundsSec, midiToFrequency } from './SampleProcessor';

/** All 7 melodic synth patches matching iOS `MelodicVoice.swift`. */
export type MelodicPatch =
  | 'funkyBass'
  | 'uprightBass'
  | 'sparkleKeytar'
  | 'funkyPiano'
  | 'spaceSynth'
  | 'kalimbaBell'
  | 'customSampler';

export interface CustomSampleSlot {
  buffer: AudioBuffer;
  /** Pre-crossfaded buffer for seamless click-free sustain looping. */
  loopBuffer: AudioBuffer | null;
  loopStartSec: number;
  loopEndSec: number;
  rootMidiNote: number;
  loopEnabled: boolean;
}

export interface MasterBus {
  input: GainNode;
  memberBuses: Record<BandMember, GainNode>;
  masterFilter: BiquadFilterNode | null;
  reverbSend: GainNode;
  masterReverbTap: GainNode;
  delayNode: DelayNode | null;
  delayWet: GainNode | null;
  limiter: DynamicsCompressorNode;
  masterGain: GainNode;
  analyser: AnalyserNode | null;
}

export interface ActiveVoiceHandle {
  release: (time?: number) => void;
  steal: (time?: number) => void;
}

export interface ScheduledNoteParams {
  patch: MelodicPatch;
  midiNote: number;
  velocity?: number;
  startTime: number;
  durationSec: number;
  customSample?: CustomSampleSlot | null;
  reverbSend?: AudioNode | null;
}

export const SAMPLER_MIN_RATE = 0.0625;
export const SAMPLER_MAX_RATE = 16.0;

/** Maps Bass Bear's vibe to its patch (`showtime` -> `funkyBass`, `cozyCraft` -> `uprightBass`). */
export function bassPatchForVibe(vibe: BandVibe): MelodicPatch {
  return vibe === 'showtime' ? 'funkyBass' : 'uprightBass';
}

/** Maps a `SynthVoice` directly to its `MelodicPatch`. */
export function melodicPatchForSynthVoice(voice: SynthVoice): MelodicPatch {
  return voice;
}

/** Musical velocity curve matching `DSPPrimitives.swift`: never silent, expressive dynamics. */
export function velocityToGain(velocity = 100): number {
  const v = Math.min(Math.max(velocity, 0), 127) / 127;
  if (v <= 0) return 0;
  return 0.12 + 0.88 * v * Math.sqrt(v);
}

/** Clamped pitch-shift playback rate for the custom tuned sampler. */
export function computeSamplerPlaybackRate(
  midiNote: number,
  rootMidiNote: number
): number {
  const raw = Math.pow(2, (midiNote - rootMidiNote) / 12);
  if (!Number.isFinite(raw)) return 1.0;
  return Math.min(Math.max(raw, SAMPLER_MIN_RATE), SAMPLER_MAX_RATE);
}

/**
 * Prepares a `CustomSampleSlot` with a pre-crossfaded sustain loop buffer so
 * `AudioBufferSourceNode.loop = true` wraps seamlessly with zero click on both live
 * `AudioContext` and `OfflineAudioContext`.
 */
export function buildCustomSampleSlot(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  rootMidiNote: number,
  loopEnabled: boolean
): CustomSampleSlot {
  const { loopStart, loopEnd } = computeLoopBoundsSec(buffer.duration);
  let loopBuffer: AudioBuffer | null = null;

  if (buffer.length >= 256 && loopEnd - loopStart >= 0.03) {
    const sr = buffer.sampleRate;
    const startIdx = Math.max(0, Math.floor(loopStart * sr));
    const endIdx = Math.min(buffer.length - 1, Math.floor(loopEnd * sr));
    const loopLen = endIdx - startIdx;
    const xfade = Math.min(
      Math.floor(loopLen / 4),
      startIdx,
      Math.round(sr * 0.014)
    );

    if (xfade >= 16) {
      try {
        const cloned = ctx.createBuffer(buffer.numberOfChannels, buffer.length, sr);
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const src = buffer.getChannelData(ch);
          const dst = cloned.getChannelData(ch);
          dst.set(src);
          // Crossfade the end of the loop region with the audio just before loopStart
          for (let i = 0; i < xfade; i++) {
            const t = i / xfade;
            const tailIdx = endIdx - xfade + i;
            const headIdx = startIdx - xfade + i;
            if (tailIdx >= 0 && tailIdx < dst.length && headIdx >= 0 && headIdx < src.length) {
              dst[tailIdx] = src[tailIdx] * (1 - t) + src[headIdx] * t;
            }
          }
        }
        loopBuffer = cloned;
      } catch {
        loopBuffer = null;
      }
    }
  }

  return {
    buffer,
    loopBuffer,
    loopStartSec: loopStart,
    loopEndSec: loopEnd,
    rootMidiNote: Number.isFinite(rootMidiNote) ? rootMidiNote : 60,
    loopEnabled,
  };
}

// MARK: - Cached per-context buffers & curves

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
let cachedSoftClipCurve: Float32Array<ArrayBuffer> | null = null;
let cachedDriveCurve: Float32Array<ArrayBuffer> | null = null;

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;

  const length = Math.round(ctx.sampleRate * 1.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic xorshift32 PRNG matching DSPPrimitives.swift
  let state = 0x12345678;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    data[i] = (state | 0) / 2147483648;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function getSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (cachedSoftClipCurve) return cachedSoftClipCurve;
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const mag = Math.abs(x);
    if (mag <= 0.8) {
      curve[i] = x;
    } else {
      const bent = 0.8 + 0.2 * Math.tanh((mag - 0.8) * 5);
      curve[i] = x < 0 ? -bent : bent;
    }
  }
  cachedSoftClipCurve = curve;
  return curve;
}

function getWarmDriveCurve(): Float32Array<ArrayBuffer> {
  if (cachedDriveCurve) return cachedDriveCurve;
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(1.65 * x);
  }
  cachedDriveCurve = curve;
  return curve;
}

function createRoomImpulseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const durationSec = 0.48;
  const length = Math.round(ctx.sampleRate * durationSec);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  let state = 0x9e3779b9;
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const white = (state | 0) / 2147483648;
      // Warm low-passed damping tail
      lp += (white - lp) * 0.35;
      const env = Math.exp((-5.2 * i) / length);
      data[i] = lp * env * 0.45;
    }
  }
  return ir;
}

/**
 * Builds the shared master output bus with a `DynamicsCompressorNode` peak limiter,
 * transparent soft-clip safety net, subtle room reverb send, and optional live analyser.
 * Works identically on live `AudioContext` and `OfflineAudioContext`.
 */
export function createMasterBus(
  ctx: BaseAudioContext,
  destination: AudioNode,
  includeAnalyser = false
): MasterBus {
  const input = ctx.createGain();
  input.gain.value = 1.0;

  // Per-member mixer buses for independent Pro Jam volume sliders
  const createMemberGain = () => {
    const g = ctx.createGain();
    g.gain.value = 1.0;
    g.connect(input);
    return g;
  };
  const memberBuses: Record<BandMember, GainNode> = {
    dinoDrummer: createMemberGain(),
    bassBear: createMemberGain(),
    synthUnicorn: createMemberGain(),
    sillyParrot: createMemberGain(),
  };

  const reverbSend = ctx.createGain();
  reverbSend.gain.value = 0.14 * 0.45;

  const masterReverbTap = ctx.createGain();
  masterReverbTap.gain.value = 1.0;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.14;

  const softClipper = ctx.createWaveShaper();
  softClipper.curve = getSoftClipCurve();
  softClipper.oversample = 'none';

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.9;

  // Musical low-pass filter sweep (wide open at 18 kHz by default)
  let masterFilter: BiquadFilterNode | null = null;
  let postFilterNode: AudioNode = input;
  if (typeof ctx.createBiquadFilter === 'function') {
    try {
      masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = 18000;
      masterFilter.Q.value = 1.1;
      input.connect(masterFilter);
      postFilterNode = masterFilter;
    } catch {
      masterFilter = null;
      postFilterNode = input;
    }
  }

  postFilterNode.connect(limiter);
  // Route reverb strictly AFTER member volume faders & master filter so 0%-volume tracks
  // never leak into the reverb tail and filter sweeps shape reverb cleanly too!
  postFilterNode.connect(masterReverbTap);
  masterReverbTap.connect(reverbSend);

  // Subtle warm room reverb send matching DSPPrimitives.swift RoomReverb
  if (typeof ctx.createConvolver === 'function') {
    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = createRoomImpulseBuffer(ctx);
      reverbSend.connect(convolver);
      convolver.connect(limiter);
    } catch {
      // Skip reverb if unavailable in minimal AudioContext shim
    }
  }

  // Tempo-synced Space Echo delay bus (dry by default: delayWet = 0)
  let delayNode: DelayNode | null = null;
  let delayWet: GainNode | null = null;
  if (typeof ctx.createDelay === 'function') {
    try {
      delayNode = ctx.createDelay(1.5);
      delayNode.delayTime.value = 0.375;
      const delayFb = ctx.createGain();
      delayFb.gain.value = 0.36;
      const delayTone = ctx.createBiquadFilter();
      delayTone.type = 'lowpass';
      delayTone.frequency.value = 3200;
      delayWet = ctx.createGain();
      delayWet.gain.value = 0;

      postFilterNode.connect(delayNode);
      delayNode.connect(delayTone);
      delayTone.connect(delayFb);
      delayFb.connect(delayNode);
      delayTone.connect(delayWet);
      delayWet.connect(limiter);
    } catch {
      delayNode = null;
      delayWet = null;
    }
  }

  limiter.connect(softClipper);
  softClipper.connect(masterGain);

  let analyser: AnalyserNode | null = null;
  if (includeAnalyser && typeof ctx.createAnalyser === 'function') {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    masterGain.connect(analyser);
    analyser.connect(destination);
  } else {
    masterGain.connect(destination);
  }

  return {
    input,
    memberBuses,
    masterFilter,
    reverbSend,
    masterReverbTap,
    delayNode,
    delayWet,
    limiter,
    masterGain,
    analyser,
  };
}

function safePanConnect(
  ctx: BaseAudioContext,
  node: AudioNode,
  destination: AudioNode,
  pan: number
): void {
  if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.min(Math.max(pan, -1), 1);
    node.connect(panner);
    panner.connect(destination);
  } else {
    node.connect(destination);
  }
}

// MARK: - Count-in Click

/** Crisp wooden metronome click for 4-beat count-in (beat 0 accented higher). */
export function triggerCountInClick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  beatIndex: number,
  time: number
): void {
  const t = Math.max(time, ctx.currentTime);
  const isAccent = beatIndex === 0;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(isAccent ? 1320 : 880, t);
  osc.frequency.exponentialRampToValueAtTime(isAccent ? 920 : 620, t + 0.035);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(isAccent ? 0.34 : 0.24, t + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(t);
  osc.stop(t + 0.065);
}

// MARK: - Dual-Vibe Drum Kit Synthesizer (Showtime & Cozy Craft)

/**
 * Triggers one synthesized drum hit at exact `time` on either live `AudioContext`
 * or `OfflineAudioContext`, matching the dual recipes in `DrumVoice.swift`.
 */
export function triggerDrum(
  ctx: BaseAudioContext,
  destination: AudioNode,
  lane: DrumLane,
  vibe: BandVibe,
  time: number,
  velocity = 110
): void {
  const velGain = velocityToGain(velocity);
  if (velGain <= 0) return;

  const t = Math.max(time, ctx.currentTime);
  const brightness = 0.55 + 0.45 * (Math.min(Math.max(velocity, 0), 127) / 127);

  if (vibe === 'showtime') {
    switch (lane) {
      case 'kick':
        renderShowtimeKick(ctx, destination, t, velGain, brightness);
        return;
      case 'snare':
        renderShowtimeSnare(ctx, destination, t, velGain, brightness);
        return;
      case 'hihat':
        renderShowtimeHiHat(ctx, destination, t, velGain, brightness);
        return;
      case 'clap':
        renderShowtimeClap(ctx, destination, t, velGain, brightness);
        return;
    }
  } else {
    switch (lane) {
      case 'kick':
        renderCozyKick(ctx, destination, t, velGain, brightness);
        return;
      case 'snare':
        renderCozySnare(ctx, destination, t, velGain, brightness);
        return;
      case 'hihat':
        renderCozyHiHat(ctx, destination, t, velGain, brightness);
        return;
      case 'clap':
        renderCozyClap(ctx, destination, t, velGain, brightness);
        return;
    }
  }
}

function renderShowtimeKick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  const out = ctx.createGain();
  out.gain.value = velGain * 0.72;
  out.connect(destination);

  // Pitch-swept sine body through gentle drive
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(152 + 210 * brightness, t);
  osc.frequency.exponentialRampToValueAtTime(98, t + 0.012);
  osc.frequency.exponentialRampToValueAtTime(47, t + 0.085);

  const bodyEnv = ctx.createGain();
  bodyEnv.gain.setValueAtTime(0.0001, t);
  bodyEnv.gain.linearRampToValueAtTime(1.0, t + 0.002);
  bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);

  const drive = ctx.createWaveShaper();
  drive.curve = getWarmDriveCurve();

  osc.connect(bodyEnv);
  bodyEnv.connect(drive);
  drive.connect(out);
  osc.start(t);
  osc.stop(t + 0.42);

  // Crisp beater noise click (2.5 ms)
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3400;
  const clickEnv = ctx.createGain();
  clickEnv.gain.setValueAtTime(0.45 * brightness, t);
  clickEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

  noise.connect(lp);
  lp.connect(clickEnv);
  clickEnv.connect(out);
  noise.start(t);
  noise.stop(t + 0.02);
}

function renderShowtimeSnare(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  const out = ctx.createGain();
  out.gain.value = velGain * 0.68;
  out.connect(destination);

  // Two-tone drum shell body (182 Hz + 331 Hz)
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, t);
  bodyGain.gain.linearRampToValueAtTime(0.85, t + 0.0015);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  bodyGain.connect(out);

  for (const [baseHz, punchHz, amp] of [
    [182, 242, 0.62],
    [331, 421, 0.34],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(punchHz, t);
    osc.frequency.exponentialRampToValueAtTime(baseHz, t + 0.022);
    const g = ctx.createGain();
    g.gain.value = amp;
    osc.connect(g);
    g.connect(bodyGain);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  // Band-passed snappy snare wires
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 950;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4200 + 4400 * brightness;

  const wireEnv = ctx.createGain();
  wireEnv.gain.setValueAtTime(0.0001, t);
  wireEnv.gain.linearRampToValueAtTime(1.0, t + 0.002);
  wireEnv.gain.exponentialRampToValueAtTime(0.28, t + 0.032);
  wireEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);

  noise.connect(hp);
  hp.connect(lp);
  lp.connect(wireEnv);
  wireEnv.connect(out);
  noise.start(t);
  noise.stop(t + 0.28);
}

function renderShowtimeHiHat(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  const out = ctx.createGain();
  out.gain.value = velGain * 0.42;
  safePanConnect(ctx, out, destination, 0.16);

  // Dual cascaded high-pass for clean metallic sizzle
  const hp1 = ctx.createBiquadFilter();
  hp1.type = 'highpass';
  hp1.frequency.value = 6800;
  const hp2 = ctx.createBiquadFilter();
  hp2.type = 'highpass';
  hp2.frequency.value = 7400;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.75 + 0.35 * brightness, t + 0.0015);
  env.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);

  hp1.connect(hp2);
  hp2.connect(env);
  env.connect(out);

  // 6 clashing square oscillators matching DrumVoice.swift metallic()
  const freqs = [410.6, 608.8, 739.2, 1045.4, 1080.0, 1600.0];
  const metalGain = ctx.createGain();
  metalGain.gain.value = 0.095;
  metalGain.connect(hp1);
  for (const hz of freqs) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = hz;
    osc.connect(metalGain);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  // Noise sparkle layer
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.65;
  noise.connect(noiseGain);
  noiseGain.connect(hp1);
  noise.start(t);
  noise.stop(t + 0.11);
}

function renderShowtimeClap(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  const out = ctx.createGain();
  out.gain.value = velGain * 0.62;
  out.connect(destination);

  // 4 quick hand-slap bursts spaced 10.5 ms apart + warm tail
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1280;
  bp.Q.value = 1.25;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  const gap = 0.0105;
  for (let k = 0; k < 4; k++) {
    const start = t + k * gap;
    env.gain.setValueAtTime(0.95, start);
    env.gain.exponentialRampToValueAtTime(k === 3 ? 0.42 : 0.12, start + 0.009);
  }
  env.gain.exponentialRampToValueAtTime(0.0001, t + gap * 3 + 0.22);

  noise.connect(bp);
  bp.connect(env);
  env.connect(out);
  noise.start(t);
  noise.stop(t + 0.32);

  // Bright crash shimmer layer behind the clap
  const shimmerNoise = ctx.createBufferSource();
  shimmerNoise.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 5200;
  const shimmerEnv = ctx.createGain();
  shimmerEnv.gain.setValueAtTime(0.28 * brightness, t + gap * 2);
  shimmerEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);

  shimmerNoise.connect(hp);
  hp.connect(shimmerEnv);
  shimmerEnv.connect(out);
  shimmerNoise.start(t);
  shimmerNoise.stop(t + 0.58);
}

function renderCozyKick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  // Hand on a cajon: warm low thump + box resonance + soft palm noise
  const out = ctx.createGain();
  out.gain.value = velGain * 0.72;
  out.connect(destination);

  const low = ctx.createOscillator();
  low.type = 'sine';
  low.frequency.setValueAtTime(106, t);
  low.frequency.exponentialRampToValueAtTime(72, t + 0.045);

  const lowEnv = ctx.createGain();
  lowEnv.gain.setValueAtTime(0.0001, t);
  lowEnv.gain.linearRampToValueAtTime(0.9, t + 0.002);
  lowEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

  low.connect(lowEnv);
  lowEnv.connect(out);
  low.start(t);
  low.stop(t + 0.29);

  // Woody box resonance (212 Hz)
  const box = ctx.createOscillator();
  box.type = 'sine';
  box.frequency.value = 212;
  const boxEnv = ctx.createGain();
  boxEnv.gain.setValueAtTime(0.0001, t);
  boxEnv.gain.linearRampToValueAtTime(0.24, t + 0.002);
  boxEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
  box.connect(boxEnv);
  boxEnv.connect(out);
  box.start(t);
  box.stop(t + 0.1);

  // Soft palm slap noise
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 650;
  const palmEnv = ctx.createGain();
  palmEnv.gain.setValueAtTime(0.55 * brightness, t);
  palmEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
  noise.connect(lp);
  lp.connect(palmEnv);
  palmEnv.connect(out);
  noise.start(t);
  noise.stop(t + 0.04);
}

function renderCozySnare(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  // Felt mallet on wooden marimba bar (1 : 3.93 : 9.2)
  const out = ctx.createGain();
  out.gain.value = velGain * 0.58;
  safePanConnect(ctx, out, destination, -0.14);

  const partials: ReadonlyArray<[number, number, number]> = [
    [392, 0.8, 0.24],
    [392 * 3.93, 0.26 * brightness, 0.075],
    [392 * 9.2, 0.12 * brightness, 0.025],
  ];

  for (const [hz, amp, decaySec] of partials) {
    if (hz >= ctx.sampleRate * 0.45) continue;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);
    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + decaySec + 0.02);
  }

  // Soft felt tap
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1600;
  const tapEnv = ctx.createGain();
  tapEnv.gain.setValueAtTime(0.4, t);
  tapEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
  noise.connect(lp);
  lp.connect(tapEnv);
  tapEnv.connect(out);
  noise.start(t);
  noise.stop(t + 0.025);
}

function renderCozyHiHat(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  _brightness: number
): void {
  // Sand shaker: gentle 20 ms swell-in and soft decay
  const out = ctx.createGain();
  out.gain.value = velGain * 0.56;
  safePanConnect(ctx, out, destination, 0.18);

  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4600;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 9800;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.9, t + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

  noise.connect(hp);
  hp.connect(lp);
  lp.connect(env);
  env.connect(out);
  noise.start(t);
  noise.stop(t + 0.16);
}

function renderCozyClap(
  ctx: BaseAudioContext,
  destination: AudioNode,
  t: number,
  velGain: number,
  brightness: number
): void {
  // Warm woodblock knock + quiet C-major wind-chime glow
  const out = ctx.createGain();
  out.gain.value = velGain * 0.6;
  safePanConnect(ctx, out, destination, 0.12);

  const partials: ReadonlyArray<[number, number, number]> = [
    [783.99, 0.7, 0.08],
    [1174.0, 0.3, 0.07],
    [1567.98, 0.17, 0.52],
    [2637.02, 0.09 * brightness, 0.32],
  ];

  for (const [hz, amp, decaySec] of partials) {
    if (hz >= ctx.sampleRate * 0.45) continue;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);
    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + decaySec + 0.02);
  }
}

// MARK: - 7 Melodic Patches (Live + Offline Scheduled)

interface PatchEnvelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  level: number;
  reverbAmount: number;
}

const PATCH_ENVELOPES: Record<MelodicPatch, PatchEnvelope> = {
  funkyBass: { attack: 0.003, decay: 0.28, sustain: 0.72, release: 0.06, level: 0.46, reverbAmount: 0.04 },
  uprightBass: { attack: 0.004, decay: 1.1, sustain: 0.001, release: 0.11, level: 0.52, reverbAmount: 0.1 },
  sparkleKeytar: { attack: 0.004, decay: 0.32, sustain: 0.58, release: 0.16, level: 0.34, reverbAmount: 0.25 },
  funkyPiano: { attack: 0.002, decay: 1.4, sustain: 0.001, release: 0.14, level: 0.36, reverbAmount: 0.22 },
  spaceSynth: { attack: 0.018, decay: 0.7, sustain: 0.75, release: 0.38, level: 0.26, reverbAmount: 0.42 },
  kalimbaBell: { attack: 0.0015, decay: 1.1, sustain: 0.001, release: 0.45, level: 0.38, reverbAmount: 0.32 },
  customSampler: { attack: 0.003, decay: 0.05, sustain: 1.0, release: 0.09, level: 0.62, reverbAmount: 0.15 },
};

/**
 * Starts a melodic voice at `startTime` and returns a handle to `release()` or `steal()` it.
 * If `autoReleaseDurationSec` is provided, schedules the release automatically (ideal for both
 * sequenced 4-bar playback and `OfflineAudioContext` song bouncing!).
 */
export function startMelodicVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  params: {
    patch: MelodicPatch;
    midiNote: number;
    velocity?: number;
    startTime: number;
    autoReleaseDurationSec?: number;
    customSample?: CustomSampleSlot | null;
    reverbSend?: AudioNode | null;
  }
): ActiveVoiceHandle {
  const noop: ActiveVoiceHandle = { release: () => {}, steal: () => {} };
  const clampedNote = Math.min(Math.max(Math.round(params.midiNote), 0), 127);
  const vel = Math.min(Math.max(params.velocity ?? 100, 0), 127);
  const velNorm = vel / 127;
  const velGain = velocityToGain(vel);
  if (velGain <= 0) return noop;

  const { patch } = params;
  if (patch === 'customSampler' && !params.customSample) {
    // Matches MelodicVoice.swift: stay cleanly silent if no custom sample is loaded yet
    return noop;
  }

  const t = Math.max(params.startTime, ctx.currentTime);
  const freq = midiToFrequency(clampedNote);
  const spec = PATCH_ENVELOPES[patch];

  // Key scaling: gently attenuate piercing ultra-high notes above C6 (MIDI 84)
  const keyScale =
    clampedNote > 84 ? Math.max(0.55, 1 - (clampedNote - 84) * 0.014) : 1;
  const voicePeakGain = velGain * spec.level * keyScale;

  // Plucked/percussive voices ring longer on lower notes, like real strings and tines
  const isPlucked =
    patch === 'uprightBass' || patch === 'funkyPiano' || patch === 'kalimbaBell';
  const ringScale = isPlucked
    ? Math.min(1.8, Math.max(0.35, Math.pow(2, (60 - clampedNote) / 30)))
    : 1;
  const effectiveDecay = spec.decay * ringScale;

  // Main ADSR amplitude envelope
  const envGain = ctx.createGain();
  const sustainLevel = Math.max(0.0001, voicePeakGain * spec.sustain);
  envGain.gain.setValueAtTime(0.0001, t);
  envGain.gain.linearRampToValueAtTime(voicePeakGain, t + spec.attack);
  if (spec.sustain < 0.999) {
    envGain.gain.exponentialRampToValueAtTime(
      sustainLevel,
      t + spec.attack + effectiveDecay
    );
  }
  envGain.connect(destination);

  if (params.reverbSend && spec.reverbAmount > 0) {
    const revTap = ctx.createGain();
    revTap.gain.value = spec.reverbAmount;
    envGain.connect(revTap);
    revTap.connect(params.reverbSend);
  }

  const stoppableNodes: AudioScheduledSourceNode[] = [];
  let released = false;
  let stolen = false;

  // Build patch-specific oscillator / filter / sampler graph
  switch (patch) {
    case 'funkyBass': {
      const saw1 = ctx.createOscillator();
      saw1.type = 'sawtooth';
      saw1.frequency.setValueAtTime(freq, t);

      const saw2 = ctx.createOscillator();
      saw2.type = 'sawtooth';
      saw2.frequency.setValueAtTime(freq * 1.004, t);

      const sawMix = ctx.createGain();
      sawMix.gain.value = 0.55;
      saw1.connect(sawMix);
      const saw2Gain = ctx.createGain();
      saw2Gain.gain.value = 0.35;
      saw2.connect(saw2Gain);
      saw2Gain.connect(sawMix);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      const baseCut = Math.min(ctx.sampleRate * 0.42, 110 + freq * 1.6);
      const snapCut = Math.min(
        ctx.sampleRate * 0.44,
        baseCut + 500 + 3200 * velNorm * velNorm
      );
      lp.frequency.setValueAtTime(snapCut, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(40, baseCut), t + 0.14);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);
      const subGain = ctx.createGain();
      subGain.gain.value = 0.72;

      const drive = ctx.createWaveShaper();
      drive.curve = getWarmDriveCurve();

      sawMix.connect(lp);
      lp.connect(drive);
      sub.connect(subGain);
      subGain.connect(drive);
      drive.connect(envGain);

      saw1.start(t);
      saw2.start(t);
      sub.start(t);
      stoppableNodes.push(saw1, saw2, sub);
      break;
    }

    case 'uprightBass': {
      const harmonics: ReadonlyArray<[number, number, number]> = [
        [1, 0.82, effectiveDecay],
        [2, 0.36, 0.45],
        [3, 0.2 * (0.5 + velNorm * 0.7), 0.18],
        [4, 0.09 * (0.5 + velNorm * 0.7), 0.14],
      ];
      for (const [mult, amp, dec] of harmonics) {
        if (freq * mult >= ctx.sampleRate * 0.44) continue;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * mult, t);
        const hGain = ctx.createGain();
        hGain.gain.setValueAtTime(amp, t);
        if (mult > 1) {
          hGain.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        }
        osc.connect(hGain);
        hGain.connect(envGain);
        osc.start(t);
        stoppableNodes.push(osc);
      }
      // Subtle finger pluck transient
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      const pluckGain = ctx.createGain();
      pluckGain.gain.setValueAtTime(0.65, t);
      pluckGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
      noise.connect(lp);
      lp.connect(pluckGain);
      pluckGain.connect(envGain);
      noise.start(t);
      noise.stop(t + 0.03);
      break;
    }

    case 'sparkleKeytar': {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.0;
      const baseCut = Math.min(ctx.sampleRate * 0.42, 900 + freq * 2.2);
      const peakCut = Math.min(
        ctx.sampleRate * 0.44,
        baseCut + 1400 + 5200 * velNorm
      );
      lp.frequency.setValueAtTime(peakCut, t);
      lp.frequency.exponentialRampToValueAtTime(
        Math.max(120, baseCut + (peakCut - baseCut) * 0.25),
        t + 0.22
      );
      lp.connect(envGain);

      // Gentle 5.4 Hz vibrato LFO that swells in after 0.2s
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.4;
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0.0001, t);
      lfoGain.gain.linearRampToValueAtTime(freq * 0.0028, t + 0.45);
      lfo.connect(lfoGain);
      lfo.start(t);
      stoppableNodes.push(lfo);

      // Wide detuned saws (L / Center / R)
      const sawSpecs: ReadonlyArray<[number, number, number]> = [
        [0.9965, 0.55, -0.55],
        [1.0, 0.42, 0],
        [1.0035, 0.55, 0.55],
      ];
      for (const [detuneMul, amp, pan] of sawSpecs) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * detuneMul, t);
        lfoGain.connect(osc.frequency);
        const g = ctx.createGain();
        g.gain.value = amp;
        osc.connect(g);
        safePanConnect(ctx, g, lp, pan);
        osc.start(t);
        stoppableNodes.push(osc);
      }

      // Octave sparkle sine partial
      if (freq * 2 < ctx.sampleRate * 0.45) {
        const top = ctx.createOscillator();
        top.type = 'sine';
        top.frequency.setValueAtTime(freq * 2, t);
        const topGain = ctx.createGain();
        topGain.gain.setValueAtTime(0.4, t);
        topGain.gain.exponentialRampToValueAtTime(0.12, t + 0.24);
        top.connect(topGain);
        topGain.connect(lp);
        top.start(t);
        stoppableNodes.push(top);
      }
      break;
    }

    case 'funkyPiano': {
      // FM electric piano: carrier + velocity-scaled bark modulator + bell tine + stereo tremolo
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq, t);

      const highScale = Math.max(0.15, Math.min(1, (1400 / freq) * 0.5));
      const barkIndex = (0.35 + 1.9 * velNorm * velNorm) * highScale;
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * barkIndex * 1.4, t);
      modGain.gain.exponentialRampToValueAtTime(
        Math.max(0.5, freq * barkIndex * 0.08),
        t + 0.35
      );
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      // Gentle 4.6 Hz stereo autopan / tremolo shimmer
      const tremOut = ctx.createGain();
      tremOut.gain.value = 0.92;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 4.6;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.08;
      lfo.connect(lfoDepth);
      lfoDepth.connect(tremOut.gain);

      carrier.connect(tremOut);
      tremOut.connect(envGain);

      carrier.start(t);
      mod.start(t);
      lfo.start(t);
      stoppableNodes.push(carrier, mod, lfo);

      // Bell-like tine attack (14th harmonic, gated below Nyquist)
      if (freq * 14 < ctx.sampleRate * 0.4) {
        const tine = ctx.createOscillator();
        tine.type = 'sine';
        tine.frequency.setValueAtTime(freq * 14, t);
        const tineGain = ctx.createGain();
        tineGain.gain.setValueAtTime(0.16 * velNorm, t);
        tineGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
        tine.connect(tineGain);
        tineGain.connect(envGain);
        tine.start(t);
        tine.stop(t + 0.09);
      }
      break;
    }

    case 'spaceSynth': {
      // Slow-breathing pad-lead: 3 saws + sub sine through a gliding resonant filter
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2.2;
      const baseCut = Math.min(
        ctx.sampleRate * 0.4,
        500 + freq * 1.8 + 900 * velNorm
      );
      const sweepCut = Math.min(
        ctx.sampleRate * 0.44,
        baseCut + 2200 * velNorm + 600
      );
      lp.frequency.setValueAtTime(sweepCut, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(100, baseCut), t + 0.45);
      lp.connect(envGain);

      // Slow 0.7 Hz filter drift LFO
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.7;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 420;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);
      lfo.start(t);
      stoppableNodes.push(lfo);

      const sawSpecs: ReadonlyArray<[number, number, number]> = [
        [0.993, 0.52, -0.6],
        [1.0, 0.38, 0],
        [1.007, 0.52, 0.6],
      ];
      for (const [detuneMul, amp, pan] of sawSpecs) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        // Brief 35 ms upward pitch scoop matching MelodicVoice.swift
        osc.frequency.setValueAtTime(freq * detuneMul * 1.03, t);
        osc.frequency.exponentialRampToValueAtTime(freq * detuneMul, t + 0.035);
        const g = ctx.createGain();
        g.gain.value = amp;
        osc.connect(g);
        safePanConnect(ctx, g, lp, pan);
        osc.start(t);
        stoppableNodes.push(osc);
      }

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq * 0.5, t);
      const subGain = ctx.createGain();
      subGain.gain.value = 0.42;
      sub.connect(subGain);
      subGain.connect(lp);
      sub.start(t);
      stoppableNodes.push(sub);
      break;
    }

    case 'kalimbaBell': {
      // Thumb-piano tine: fundamental + 2.756x & 5.404x inharmonic partials + soft thumb tick
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(freq, t);
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.88;
      body.connect(bodyGain);
      bodyGain.connect(envGain);
      body.start(t);
      stoppableNodes.push(body);

      const lean = clampedNote % 2 === 0 ? 0.35 : -0.35;
      const overtones: ReadonlyArray<[number, number, number]> = [
        [2.756, 0.12 + 0.2 * velNorm, 0.16],
        [5.404, 0.04 + 0.14 * velNorm, 0.065],
      ];
      for (const [ratio, amp, dec] of overtones) {
        if (freq * ratio >= ctx.sampleRate * 0.42) continue;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(amp, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        osc.connect(g);
        safePanConnect(ctx, g, envGain, lean);
        osc.start(t);
        osc.stop(t + dec + 0.02);
      }

      // Soft thumb tick
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const tickGain = ctx.createGain();
      tickGain.gain.setValueAtTime(0.45, t);
      tickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
      noise.connect(lp);
      lp.connect(tickGain);
      tickGain.connect(envGain);
      noise.start(t);
      noise.stop(t + 0.02);
      break;
    }

    case 'customSampler': {
      const slot = params.customSample!;
      const rate = computeSamplerPlaybackRate(clampedNote, slot.rootMidiNote);
      const source = ctx.createBufferSource();
      const useLoop =
        slot.loopEnabled && slot.loopEndSec - slot.loopStartSec >= 0.03;
      source.buffer = useLoop && slot.loopBuffer ? slot.loopBuffer : slot.buffer;
      source.playbackRate.setValueAtTime(rate, t);

      if (useLoop) {
        source.loop = true;
        source.loopStart = slot.loopStartSec;
        source.loopEnd = slot.loopEndSec;
      }

      source.connect(envGain);
      source.start(t);
      stoppableNodes.push(source);
      break;
    }
  }

  const releaseAt = (releaseTime?: number, releaseDuration = spec.release) => {
    if (released || stolen) return;
    released = true;
    const rt = Math.max(releaseTime ?? ctx.currentTime, t + 0.002);
    const fadeSec = Math.max(0.004, releaseDuration);
    try {
      envGain.gain.cancelScheduledValues(rt);
      if (typeof envGain.gain.setTargetAtTime === 'function' && releaseDuration === spec.release) {
        // Compute safe current anchor and smoothly ramp to silence
        const anchor = Math.max(0.0001, sustainLevel);
        envGain.gain.setValueAtTime(
          rt < t + spec.attack ? voicePeakGain : anchor,
          rt
        );
      }
      envGain.gain.exponentialRampToValueAtTime(0.0001, rt + fadeSec);
      envGain.gain.linearRampToValueAtTime(0, rt + fadeSec + 0.004);
    } catch {
      // Ignore scheduling errors on disposed contexts
    }

    const stopTime = rt + fadeSec + 0.02;
    for (const node of stoppableNodes) {
      try {
        node.stop(stopTime);
      } catch {
        // Node may already have finished naturally
      }
    }
  };

  /** Immediately silences and stops a voice even if autoReleaseDurationSec already scheduled a later release. */
  const stealAt = (stealTime?: number) => {
    if (stolen) return;
    stolen = true;
    released = true;
    const st = Math.max(stealTime ?? ctx.currentTime, t);
    const fadeSec = 0.008;
    try {
      envGain.gain.cancelScheduledValues(st);
      const currentVal =
        typeof envGain.gain.value === 'number' && Number.isFinite(envGain.gain.value)
          ? Math.max(0.0001, envGain.gain.value)
          : Math.max(0.0001, voicePeakGain);
      envGain.gain.setValueAtTime(currentVal, st);
      envGain.gain.linearRampToValueAtTime(0, st + fadeSec);
    } catch {
      // Ignore scheduling errors on disposed contexts
    }

    const stopTime = st + fadeSec + 0.01;
    for (const node of stoppableNodes) {
      try {
        node.stop(stopTime);
      } catch {
        // Node may already have finished or had an earlier stop scheduled
      }
    }
  };

  if (params.autoReleaseDurationSec !== undefined) {
    const dur = Math.max(0.03, params.autoReleaseDurationSec);
    releaseAt(t + dur, spec.release);
  }

  return {
    release: (time?: number) => releaseAt(time, spec.release),
    steal: (time?: number) => stealAt(time),
  };
}

/** Convenience wrapper for scheduled sequenced / offline notes. */
export function scheduleMelodicNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  params: ScheduledNoteParams
): ActiveVoiceHandle {
  return startMelodicVoice(ctx, destination, {
    patch: params.patch,
    midiNote: params.midiNote,
    velocity: params.velocity,
    startTime: params.startTime,
    autoReleaseDurationSec: params.durationSec,
    customSample: params.customSample,
    reverbSend: params.reverbSend,
  });
}

// MARK: - Live Polyphonic SynthEngine Controller

export class SynthEngine {
  private readonly ctx: AudioContext;
  private readonly bus: MasterBus;
  private readonly maxPolyphony = 24;
  private readonly activeVoices = new Map<
    string,
    { handle: ActiveVoiceHandle; startedAt: number }
  >();
  private customSample: CustomSampleSlot | null = null;

  constructor(ctx: AudioContext, destination: AudioNode = ctx.destination) {
    this.ctx = ctx;
    this.bus = createMasterBus(ctx, destination, true);
  }

  get masterInput(): GainNode {
    return this.bus.input;
  }

  getMemberBus(member: BandMember): GainNode {
    return this.bus.memberBuses[member];
  }

  setMemberVolume(member: BandMember, volume: number): void {
    const clamped = Math.min(1.0, Math.max(0, Number.isFinite(volume) ? volume : 1));
    const gainParam = this.bus.memberBuses[member].gain;
    const t = this.ctx.currentTime;
    try {
      if (typeof gainParam.setTargetAtTime === 'function') {
        gainParam.setTargetAtTime(clamped, t, 0.015);
      } else {
        gainParam.value = clamped;
      }
    } catch {
      gainParam.value = clamped;
    }
  }

  setMasterFx(fx: Partial<MasterFxSettings>, bpm = 110): void {
    const t = this.ctx.currentTime;
    if (fx.filterCutoffHz !== undefined && this.bus.masterFilter) {
      const freq = Math.min(18000, Math.max(400, fx.filterCutoffHz));
      try {
        if (typeof this.bus.masterFilter.frequency.setTargetAtTime === 'function') {
          this.bus.masterFilter.frequency.setTargetAtTime(freq, t, 0.02);
        } else {
          this.bus.masterFilter.frequency.value = freq;
        }
      } catch {
        this.bus.masterFilter.frequency.value = freq;
      }
    }

    if (fx.reverbMix !== undefined) {
      const rev = Math.min(0.6, Math.max(0, fx.reverbMix)) * 0.45;
      try {
        if (typeof this.bus.reverbSend.gain.setTargetAtTime === 'function') {
          this.bus.reverbSend.gain.setTargetAtTime(rev, t, 0.025);
        } else {
          this.bus.reverbSend.gain.value = rev;
        }
      } catch {
        this.bus.reverbSend.gain.value = rev;
      }
    }

    if (fx.delayMix !== undefined && this.bus.delayWet) {
      const wet = Math.min(0.5, Math.max(0, fx.delayMix));
      try {
        if (typeof this.bus.delayWet.gain.setTargetAtTime === 'function') {
          this.bus.delayWet.gain.setTargetAtTime(wet, t, 0.025);
        } else {
          this.bus.delayWet.gain.value = wet;
        }
      } catch {
        this.bus.delayWet.gain.value = wet;
      }
    }

    if (this.bus.delayNode && Number.isFinite(bpm) && bpm > 0) {
      // Dotted 8th echo synced cleanly to song BPM (classic pop/electronic groove delay!)
      const delaySec = Math.min(1.2, Math.max(0.12, (60 / bpm) * 0.75));
      try {
        if (typeof this.bus.delayNode.delayTime.setTargetAtTime === 'function') {
          this.bus.delayNode.delayTime.setTargetAtTime(delaySec, t, 0.03);
        } else {
          this.bus.delayNode.delayTime.value = delaySec;
        }
      } catch {
        this.bus.delayNode.delayTime.value = delaySec;
      }
    }
  }

  get reverbSend(): GainNode {
    return this.bus.reverbSend;
  }

  get analyser(): AnalyserNode | null {
    return this.bus.analyser;
  }

  getCustomSampleSlot(): CustomSampleSlot | null {
    return this.customSample;
  }

  setCustomSample(
    buffer: AudioBuffer,
    rootMidiNote: number,
    loopEnabled: boolean
  ): void {
    this.customSample = buildCustomSampleSlot(
      this.ctx,
      buffer,
      rootMidiNote,
      loopEnabled
    );
  }

  updateCustomSampleSettings(rootMidiNote: number, loopEnabled: boolean): void {
    if (!this.customSample) return;
    if (
      this.customSample.rootMidiNote === rootMidiNote &&
      this.customSample.loopEnabled === loopEnabled
    ) {
      return;
    }
    this.customSample = buildCustomSampleSlot(
      this.ctx,
      this.customSample.buffer,
      rootMidiNote,
      loopEnabled
    );
  }

  clearCustomSample(): void {
    this.customSample = null;
  }

  playDrum(
    lane: DrumLane,
    vibe: BandVibe,
    velocity = 110,
    time = this.ctx.currentTime,
    bypassMixer = false
  ): void {
    const dest = bypassMixer ? this.bus.input : this.bus.memberBuses.dinoDrummer;
    triggerDrum(this.ctx, dest, lane, vibe, time, velocity);
  }

  playCountInClick(beatIndex: number, time = this.ctx.currentTime): void {
    triggerCountInClick(this.ctx, this.bus.input, beatIndex, time);
  }

  private destinationForPatch(patch: MelodicPatch, bypassMixer = false): GainNode {
    if (bypassMixer) return this.bus.input;
    return patch === 'funkyBass' || patch === 'uprightBass'
      ? this.bus.memberBuses.bassBear
      : this.bus.memberBuses.synthUnicorn;
  }

  noteOn(
    voiceKey: string,
    patch: MelodicPatch,
    midiNote: number,
    velocity = 100,
    time = this.ctx.currentTime,
    bypassMixer = false
  ): void {
    // Re-striking the same key steals the old voice smoothly (6 ms fade, zero click)
    const existing = this.activeVoices.get(voiceKey);
    if (existing) {
      existing.handle.steal(time);
      this.activeVoices.delete(voiceKey);
    }

    // Enforce safe polyphony cap so enthusiastic mashing never glitches audio
    if (this.activeVoices.size >= this.maxPolyphony) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, v] of this.activeVoices.entries()) {
        if (v.startedAt < oldestTime) {
          oldestTime = v.startedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        this.activeVoices.get(oldestKey)?.handle.steal(time);
        this.activeVoices.delete(oldestKey);
      }
    }

    const handle = startMelodicVoice(
      this.ctx,
      this.destinationForPatch(patch, bypassMixer),
      {
        patch,
        midiNote,
        velocity,
        startTime: time,
        customSample: this.customSample,
        // Reverb is tapped post-memberBus & post-filter on MasterBus so zero-volume tracks never leak!
        reverbSend: null,
      }
    );
    this.activeVoices.set(voiceKey, { handle, startedAt: time });
  }

  noteOff(voiceKey: string, time = this.ctx.currentTime): void {
    const existing = this.activeVoices.get(voiceKey);
    if (!existing) return;
    existing.handle.release(time);
    this.activeVoices.delete(voiceKey);
  }

  scheduleNote(
    patch: MelodicPatch,
    midiNote: number,
    velocity: number,
    startTime: number,
    durationSec: number
  ): ActiveVoiceHandle {
    return scheduleMelodicNote(this.ctx, this.destinationForPatch(patch), {
      patch,
      midiNote,
      velocity,
      startTime,
      durationSec,
      customSample: this.customSample,
      reverbSend: null,
    });
  }

  releaseAllLiveVoices(time = this.ctx.currentTime): void {
    for (const entry of this.activeVoices.values()) {
      entry.handle.steal(time);
    }
    this.activeVoices.clear();
  }
}
