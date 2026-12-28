import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_DRUM_LANES,
  ALL_PARROT_VOICE_FX,
  createBlankSong,
  dinoStomp,
} from '../../core/models';
import type { RecordingOutcome } from '../../core/types';
import {
  AssetPlayer,
  FourBarRecorder,
  MicCapture,
  MicPitchListener,
  SAMPLER_MAX_RATE,
  SAMPLER_MIN_RATE,
  WebStudioAudioEngine,
  autoTrimBounds,
  bounceSongToWav,
  buildCustomSampleSlot,
  computeSamplerPlaybackRate,
  createMasterBus,
  createStudioAudioEngine,
  detectPitchHz,
  encodeWav,
  encodeWavBuffer,
  extractWaveformPeaks,
  getParrotFxRate,
  getParrotTriggerBeats,
  getSilentWavDataUri,
  kickWebAudioContextSync,
  parseWavPcm,
  scheduleMelodicNote,
  scheduleParrotClipNode,
  setPreferredAudioSession,
  sliceFloat32,
  triggerDrum,
  type MelodicPatch,
} from '../index';

function makeSine(
  freqHz: number,
  durationSec: number,
  sampleRate = 44100,
  amplitude = 0.8
): Float32Array {
  const frames = Math.round(durationSec * sampleRate);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

function makeHarmonicTone(
  freqHz: number,
  durationSec: number,
  sampleRate = 48000
): Float32Array {
  const frames = Math.round(durationSec * sampleRate);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    out[i] =
      0.68 * Math.sin(2 * Math.PI * freqHz * t) +
      0.22 * Math.sin(2 * Math.PI * freqHz * 2 * t) +
      0.08 * Math.sin(2 * Math.PI * freqHz * 3 * t);
  }
  return out;
}

function makeDeterministicNoise(frames: number, seed = 0xdeadbeef): Float32Array {
  const out = new Float32Array(frames);
  let state = seed >>> 0;
  for (let i = 0; i < frames; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = ((state | 0) / 2147483648) * 0.7;
  }
  return out;
}

/** Minimal spec-shaped Web Audio mock for verifying node graph wiring across all patches & FX. */
function createMockAudioContext(sampleRate = 44100) {
  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNode = <T extends Record<string, unknown>>(extra?: T) => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    ...(extra ?? ({} as T)),
  });

  const createdSources: Array<{
    playbackRate: ReturnType<typeof makeParam>;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    buffer: AudioBuffer | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const createdOscs: Array<{
    type: string;
    frequency: ReturnType<typeof makeParam>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const ctx = {
    sampleRate,
    currentTime: 0,
    state: 'running',
    destination: makeNode(),
    createBuffer: (channels: number, length: number, sr: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate: sr,
        duration: length / sr,
        getChannelData: (ch: number) => data[ch],
        copyToChannel: (src: Float32Array, ch: number) => {
          data[ch].set(src.subarray(0, length));
        },
      } as unknown as AudioBuffer;
    },
    createGain: () => makeNode({ gain: makeParam(1) }),
    createOscillator: () => {
      const osc = makeNode({
        type: 'sine',
        frequency: makeParam(440),
        start: vi.fn(),
        stop: vi.fn(),
      });
      createdOscs.push(osc);
      return osc;
    },
    createDelay: () => makeNode({ delayTime: makeParam(0) }),
    createBiquadFilter: () =>
      makeNode({
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0),
      }),
    createBufferSource: () => {
      const src = makeNode({
        buffer: null as AudioBuffer | null,
        playbackRate: makeParam(1),
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        start: vi.fn(),
        stop: vi.fn(),
      });
      createdSources.push(src);
      return src;
    },
    createDynamicsCompressor: () =>
      makeNode({
        threshold: makeParam(-4),
        knee: makeParam(6),
        ratio: makeParam(12),
        attack: makeParam(0.002),
        release: makeParam(0.14),
      }),
    createWaveShaper: () => makeNode({ curve: null, oversample: 'none' }),
    createConvolver: () => makeNode({ buffer: null }),
    createStereoPanner: () => makeNode({ pan: makeParam(0) }),
    createAnalyser: () =>
      makeNode({
        fftSize: 256,
        smoothingTimeConstant: 0.72,
        getFloatTimeDomainData: vi.fn(),
      }),
  };

  return { ctx: ctx as unknown as BaseAudioContext, createdSources, createdOscs };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SampleProcessor — WAV Encoding & Decoding', () => {
  it('encodes valid stereo 16-bit PCM RIFF WAV headers and round-trips audio samples', async () => {
    const sampleRate = 44100;
    const left = makeSine(440, 0.05, sampleRate, 0.75);
    const right = makeSine(660, 0.05, sampleRate, 0.5);

    const blob = encodeWav([left, right], sampleRate);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('audio/wav');

    const raw = encodeWavBuffer([left, right], sampleRate);
    expect(blob.size).toBe(raw.byteLength);

    const view = new DataView(raw);
    const ascii = (offset: number, len: number) =>
      Array.from({ length: len }, (_, i) =>
        String.fromCharCode(view.getUint8(offset + i))
      ).join('');

    const expectedDataBytes = left.length * 2 * 2; // frames * 2ch * 2bytes
    expect(ascii(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + expectedDataBytes);
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16); // PCM chunk size
    expect(view.getUint16(20, true)).toBe(1); // AudioFormat PCM
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(sampleRate);
    expect(view.getUint32(28, true)).toBe(sampleRate * 4); // ByteRate
    expect(view.getUint16(32, true)).toBe(4); // BlockAlign
    expect(view.getUint16(34, true)).toBe(16); // BitsPerSample
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(expectedDataBytes);
    expect(raw.byteLength).toBe(44 + expectedDataBytes);

    const parsed = parseWavPcm(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.sampleRate).toBe(sampleRate);
    expect(parsed!.channels).toHaveLength(2);
    expect(parsed!.channels[0].length).toBe(left.length);

    for (let i = 0; i < 200; i++) {
      expect(parsed!.channels[0][i]).toBeCloseTo(left[i], 3);
      expect(parsed!.channels[1][i]).toBeCloseTo(right[i], 3);
    }
  });

  it('sanitizes out-of-range and non-finite samples during WAV encoding', () => {
    const dirty = new Float32Array([NaN, Infinity, -Infinity, 2.5, -2.5, 0]);
    const buf = encodeWavBuffer([dirty], 48000);
    const parsed = parseWavPcm(buf);
    expect(parsed).not.toBeNull();
    expect(parsed!.channels[0][0]).toBe(0);
    expect(parsed!.channels[0][1]).toBe(0);
    expect(parsed!.channels[0][2]).toBe(0);
    expect(parsed!.channels[0][3]).toBeCloseTo(1, 3);
    expect(parsed!.channels[0][4]).toBeCloseTo(-1, 3);
  });
});

describe('SampleProcessor — YIN Pitch Detection', () => {
  it('detects A4 (440 Hz -> MIDI 69) with high accuracy and confidence', () => {
    const samples = makeSine(440, 0.4, 44100, 0.8);
    const result = detectPitchHz(samples, 44100);
    expect(result.frequencyHz).not.toBeNull();
    expect(result.frequencyHz!).toBeCloseTo(440, 0);
    expect(Math.abs(result.frequencyHz! - 440)).toBeLessThan(1.2);
    expect(Math.round(result.rootMidiNote)).toBe(69);
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it('detects C4 (261.63 Hz -> MIDI 60) with high accuracy and confidence', () => {
    const samples = makeSine(261.625565, 0.4, 48000, 0.8);
    const result = detectPitchHz(samples, 48000);
    expect(result.frequencyHz).not.toBeNull();
    expect(Math.abs(result.frequencyHz! - 261.625565)).toBeLessThan(1.0);
    expect(Math.round(result.rootMidiNote)).toBe(60);
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it('detects harmonic vocal/instrument tones accurately without octave errors', () => {
    const g3 = 196.0; // MIDI 55
    const samples = makeHarmonicTone(g3, 0.5, 48000);
    const result = detectPitchHz(samples, 48000);
    expect(result.frequencyHz).not.toBeNull();
    expect(Math.abs(result.frequencyHz! - g3)).toBeLessThan(1.5);
    expect(Math.round(result.rootMidiNote)).toBe(55);
  });

  it('falls back cleanly to rootMidiNote 60 for silence and unpitched noise', () => {
    const silence = new Float32Array(44100);
    const silentRes = detectPitchHz(silence, 44100);
    expect(silentRes.frequencyHz).toBeNull();
    expect(silentRes.rootMidiNote).toBe(60);
    expect(silentRes.confidence).toBe(0);

    const roarNoise = makeDeterministicNoise(44100);
    const noiseRes = detectPitchHz(roarNoise, 44100);
    expect(noiseRes.frequencyHz).toBeNull();
    expect(noiseRes.rootMidiNote).toBe(60);
    expect(noiseRes.confidence).toBe(0);
  });
});

describe('SampleProcessor — Auto-Trim, Slicing & 72-Bar Waveform Peaks', () => {
  it('auto-trims leading & trailing silence with ~20 ms head and ~50 ms tail padding', () => {
    const sampleRate = 48000;
    const totalFrames = Math.round(1.5 * sampleRate);
    const clip = new Float32Array(totalFrames);

    // Put a 0.4 s 440 Hz tone from 0.50 s to 0.90 s
    const startIdx = Math.round(0.5 * sampleRate);
    const endIdx = Math.round(0.9 * sampleRate);
    for (let i = startIdx; i < endIdx; i++) {
      clip[i] = 0.7 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const bounds = autoTrimBounds(clip, sampleRate);
    expect(bounds.startSec).toBeCloseTo(0.48, 2);
    expect(bounds.endSec).toBeCloseTo(0.95, 2);
    expect(bounds.endSec - bounds.startSec).toBeGreaterThanOrEqual(0.15);
  });

  it('enforces a minimum 0.15 s trimmed length for very brief percussive sounds', () => {
    const sampleRate = 44100;
    const clip = new Float32Array(sampleRate); // 1.0 s total
    const blipStart = Math.round(0.5 * sampleRate);
    const blipLen = Math.round(0.025 * sampleRate); // 25 ms blip
    for (let i = 0; i < blipLen; i++) {
      clip[blipStart + i] = 0.9 * Math.sin((2 * Math.PI * 800 * i) / sampleRate);
    }

    const bounds = autoTrimBounds(clip, sampleRate);
    expect(bounds.endSec - bounds.startSec).toBeGreaterThanOrEqual(0.149);
    expect(bounds.startSec).toBeGreaterThanOrEqual(0);
    expect(bounds.endSec).toBeLessThanOrEqual(1.0);
  });

  it('slices audio with click-free 4 ms cosine fade-in and fade-out', () => {
    const sampleRate = 44100;
    const dcSignal = new Float32Array(sampleRate).fill(0.8);
    const sliced = sliceFloat32(dcSignal, sampleRate, 0.2, 0.5);

    expect(sliced.length).toBe(Math.round(0.3 * sampleRate));
    // Edges are smoothly faded down to zero
    expect(sliced[0]).toBe(0);
    expect(Math.abs(sliced[sliced.length - 1])).toBeLessThan(0.01);
    // Steady center remains full amplitude
    expect(sliced[Math.floor(sliced.length / 2)]).toBeCloseTo(0.8, 3);
  });

  it('extracts 72 normalized [0..1] waveform peaks aligned with audio energy', () => {
    const sampleRate = 44100;
    const buffer = new Float32Array(sampleRate);
    // Loud burst strictly in middle third (bars ~24..48)
    for (let i = Math.floor(sampleRate / 3); i < Math.floor((2 * sampleRate) / 3); i++) {
      buffer[i] = 0.9 * Math.sin((2 * Math.PI * 300 * i) / sampleRate);
    }

    const peaks = extractWaveformPeaks(buffer);
    expect(peaks).toHaveLength(72);
    expect(Math.max(...peaks)).toBeCloseTo(1.0, 4);
    expect(Math.min(...peaks)).toBe(0);
    expect(peaks[0]).toBe(0);
    expect(peaks[71]).toBe(0);
    expect(peaks[36]).toBeGreaterThan(0.95);

    const silentPeaks = extractWaveformPeaks(new Float32Array(1024), 72);
    expect(silentPeaks).toHaveLength(72);
    expect(silentPeaks.every((v) => v === 0)).toBe(true);
  });
});

describe('ParrotMixer & SynthEngine — FX Ratios, Triggers & Polyphonic Graph', () => {
  it('computes exact Parrot FX playback rate ratios', () => {
    expect(getParrotFxRate('normal')).toBe(1.0);
    expect(getParrotFxRate('squeakyParrot')).toBeCloseTo(Math.pow(2, 700 / 1200), 6);
    expect(getParrotFxRate('squeakyParrot')).toBeCloseTo(1.4983, 4);
    expect(getParrotFxRate('sillyRobot')).toBeCloseTo(Math.pow(2, -150 / 1200), 6);
    expect(getParrotFxRate('sillyRobot')).toBeCloseTo(0.917, 4);
    expect(getParrotFxRate('giantDino')).toBeCloseTo(Math.pow(2, -600 / 1200), 6);
    expect(getParrotFxRate('giantDino')).toBeCloseTo(0.7071, 4);
  });

  it('schedules Parrot repeatEveryBar and single startBeat trigger positions cleanly', () => {
    expect(getParrotTriggerBeats({ startBeat: 8, repeatEveryBar: false })).toEqual([8]);
    expect(getParrotTriggerBeats({ startBeat: 6, repeatEveryBar: true })).toEqual([
      2, 6, 10, 14,
    ]);
    expect(getParrotTriggerBeats({ startBeat: 0, repeatEveryBar: true })).toEqual([
      0, 4, 8, 12,
    ]);
  });

  it('clamps custom sampler playback rates safely into [0.0625, 16.0]', () => {
    expect(computeSamplerPlaybackRate(60, 60)).toBe(1.0);
    expect(computeSamplerPlaybackRate(72, 60)).toBeCloseTo(2.0, 6);
    expect(computeSamplerPlaybackRate(48, 60)).toBeCloseTo(0.5, 6);
    expect(computeSamplerPlaybackRate(0, 127)).toBe(SAMPLER_MIN_RATE);
    expect(computeSamplerPlaybackRate(127, 0)).toBe(SAMPLER_MAX_RATE);
  });

  it('wires all 7 melodic patches, dual-vibe drums, and 4 Parrot FX cleanly on BaseAudioContext', () => {
    const { ctx, createdSources } = createMockAudioContext(44100);
    const bus = createMasterBus(ctx, ctx.destination, true);
    expect(bus.limiter.ratio.value).toBeGreaterThanOrEqual(8);

    // Dual-vibe drum kits
    for (const vibe of ['showtime', 'cozyCraft'] as const) {
      for (const lane of ALL_DRUM_LANES) {
        expect(() => triggerDrum(ctx, bus.input, lane, vibe, 0.1, 110)).not.toThrow();
      }
    }

    // Build a custom sample slot with sustain loop enabled
    const rawBuf = ctx.createBuffer(1, 22050, 44100);
    rawBuf.getChannelData(0).set(makeSine(261.63, 0.5, 44100, 0.8));
    const slot = buildCustomSampleSlot(ctx, rawBuf, 60, true);
    expect(slot.loopBuffer).not.toBeNull();
    expect(slot.loopEndSec).toBeGreaterThan(slot.loopStartSec);

    const patches: MelodicPatch[] = [
      'funkyBass',
      'uprightBass',
      'sparkleKeytar',
      'funkyPiano',
      'spaceSynth',
      'kalimbaBell',
      'customSampler',
    ];
    for (const patch of patches) {
      const handle = scheduleMelodicNote(ctx, bus.input, {
        patch,
        midiNote: 72,
        velocity: 105,
        startTime: 0.2,
        durationSec: 0.4,
        customSample: slot,
        reverbSend: bus.reverbSend,
      });
      expect(typeof handle.release).toBe('function');
      expect(typeof handle.steal).toBe('function');
    }

    // Verify customSampler configured playbackRate ~ 2.0 (C5 vs C4 root) and sustain loop
    const samplerSrc = createdSources[createdSources.length - 1];
    expect(samplerSrc.loop).toBe(true);
    expect(samplerSrc.playbackRate.setValueAtTime).toHaveBeenCalledWith(2, 0.2);

    // Verify all 4 Parrot Voice FX chains construct cleanly
    for (const fx of ALL_PARROT_VOICE_FX) {
      const playback = scheduleParrotClipNode(ctx, bus.input, rawBuf, {
        fx,
        startTime: 0.5,
        isQuickClip: true,
      });
      expect(typeof playback.stop).toBe('function');
    }
  });
});

describe('MicPitchListener — 80 ms Stability Debounce & Feedback Suppression', () => {
  it('requires 80 ms stability before emitting, never machine-guns, and honors speaker mute window', () => {
    const received: number[] = [];
    const listener = new MicPitchListener({ stabilityDurationMs: 80 });
    const a4Window = makeSine(440, 2048 / 48000, 48000, 0.4);
    const c5Window = makeSine(523.25, 2048 / 48000, 48000, 0.4);

    // Directly test pure frame processing with deterministic timestamps
    expect(listener.processFrame(a4Window, 48000, 1000)).toBeNull(); // 0 ms
    expect(listener.processFrame(a4Window, 48000, 1030)).toBeNull(); // 30 ms
    expect(listener.processFrame(a4Window, 48000, 1060)).toBeNull(); // 60 ms

    const confirmed = listener.processFrame(a4Window, 48000, 1090); // 90 ms >= 80 ms
    expect(confirmed).not.toBeNull();
    expect(confirmed!.midiNote).toBe(69);
    received.push(confirmed!.midiNote);

    // Sustained A4 does NOT re-emit
    expect(listener.processFrame(a4Window, 48000, 1120)).toBeNull();
    expect(listener.processFrame(a4Window, 48000, 1200)).toBeNull();

    // Moving to C5 requires another 80 ms stability window
    expect(listener.processFrame(c5Window, 48000, 1250)).toBeNull();
    const nextNote = listener.processFrame(c5Window, 48000, 1340);
    expect(nextNote).not.toBeNull();
    expect(nextNote!.midiNote).toBe(72);

    // Speaker suppression gate blocks pitch detection until window expires
    const now = Date.now();
    listener.suppressFor(250);
    expect(listener.processFrame(a4Window, 48000, now + 50)).toBeNull();
    expect(listener.processFrame(a4Window, 48000, now + 150)).toBeNull();
    expect(listener.processFrame(a4Window, 48000, now + 300)).toBeNull(); // starts new candidate
    const afterMute = listener.processFrame(a4Window, 48000, now + 390);
    expect(afterMute).not.toBeNull();
    expect(afterMute!.midiNote).toBe(69);
  });
});

describe('MicCapture — Synchronous Buffer Reset', () => {
  it('synchronously wipes buffer state on resetBufferSync before arming', () => {
    const capture = new MicCapture();
    capture.resetBufferSync();
    expect(capture.isCapturing).toBe(false);
    expect(capture.capturedSampleCount).toBe(0);
    expect(capture.hasReachedMaxDuration).toBe(false);
  });
});

describe('WebStudioAudioEngine & FourBarRecorder — Recording, Early-Stop Commit & WAV Bounce', () => {
  it('commits every played melodic note on finishRecordingEarly instead of discarding them', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T00:00:00.000Z'));

    const engine = createStudioAudioEngine();
    const baseSong = createBlankSong('showtime', 120); // 0.5 s per beat -> 2.0 s count-in
    engine.setProject(baseSong);

    const outcomes: Array<{ member: string; outcome: RecordingOutcome }> = [];
    engine.onRecordingComplete((member, outcome) => {
      outcomes.push({ member, outcome });
    });

    await engine.startFourBarRecording('synthUnicorn');
    expect(engine.getState().isPlaying).toBe(true);
    expect(engine.getState().recordingMember).toBe('synthUnicorn');
    expect(engine.getState().countInBeat).toBe(1);

    // Advance cleanly past the 4-beat count-in (2000 ms at 120 BPM) into bar 1
    vi.advanceTimersByTime(2050);
    expect(engine.getState().countInBeat).toBeNull();

    // Play 3 notes (release 2, leave the 3rd held when tapping Stop Rec early)
    engine.noteOn('synthUnicorn', 60, 108);
    vi.advanceTimersByTime(250); // 0.5 beats
    engine.noteOff('synthUnicorn', 60);

    engine.noteOn('synthUnicorn', 64, 104);
    vi.advanceTimersByTime(250);
    engine.noteOff('synthUnicorn', 64);

    engine.noteOn('synthUnicorn', 67, 112);
    vi.advanceTimersByTime(300);

    expect(engine.getState().recordingNoteCount).toBe(3);

    // Tap "Keep & Stop" early!
    engine.finishRecordingEarly();

    expect(engine.getState().recordingMember).toBeNull();
    expect(engine.getState().recordingNoteCount).toBe(0);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].member).toBe('synthUnicorn');
    expect(outcomes[0].outcome.kind).toBe('melodicNotes');

    if (outcomes[0].outcome.kind === 'melodicNotes') {
      const notes = outcomes[0].outcome.notes;
      expect(notes).toHaveLength(3);
      expect(notes.map((n) => n.midiNote)).toEqual([60, 64, 67]);
      // Every note (including the held 3rd note) has a valid positive duration and shared layerID
      expect(notes.every((n) => n.durationBeats >= 0.0625 && n.durationBeats < 4)).toBe(true);
      expect(new Set(notes.map((n) => n.layerID)).size).toBe(1);
    }

    engine.dispose();
  });

  it('cancels cleanly when finishRecordingEarly is called with 0 captured notes, and discards on cancelRecording', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T00:00:00.000Z'));

    const engine = createStudioAudioEngine();
    engine.setProject(createBlankSong('showtime', 120));

    const outcomes: RecordingOutcome[] = [];
    engine.onRecordingComplete((_member, outcome) => outcomes.push(outcome));

    // Case 1: Stop early with 0 notes -> cancels without committing
    await engine.startFourBarRecording('bassBear');
    vi.advanceTimersByTime(2100);
    engine.finishRecordingEarly();
    expect(outcomes).toHaveLength(0);
    expect(engine.getState().recordingMember).toBeNull();

    // Case 2: Cancel after playing notes -> discards cleanly
    await engine.startFourBarRecording('bassBear');
    vi.advanceTimersByTime(2100);
    engine.noteOn('bassBear', 36, 110);
    expect(engine.getState().recordingNoteCount).toBe(1);
    engine.cancelRecording();
    expect(outcomes).toHaveLength(0);
    expect(engine.getState().recordingMember).toBeNull();

    engine.dispose();
  });

  it('commits drum recording hits (including -0.25 beat early grace) on finishRecordingEarly and full 4-bar end', async () => {
    const base = createBlankSong('showtime', 120);
    const recorder = new FourBarRecorder('dinoDrummer', 'sparkleKeytar');

    // Early excited hit 0.1 beats before bar 1 snaps to step 0
    expect(recorder.recordDrumHit('kick', -0.1)).toBe(true);
    // Hit at beat 1.0 snaps to step 2 (snare backbeat)
    expect(recorder.recordDrumHit('snare', 1.0)).toBe(true);
    // Hit way too early during count-in (-2.0) is ignored
    expect(recorder.recordDrumHit('clap', -2.0)).toBe(false);

    expect(recorder.capturedCount).toBe(2);
    const outcome = recorder.buildOutcome(base);
    expect(outcome.kind).toBe('drumPattern');
    if (outcome.kind === 'drumPattern') {
      expect(outcome.pattern.kick[0]).toBe(true);
      expect(outcome.pattern.snare[2]).toBe(true);
      expect(outcome.pattern.clap.every((v) => !v)).toBe(true);
    }
  });

  it('auto-commits a 4-bar pass automatically when playback crosses beat 16', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T00:00:00.000Z'));

    const engine = createStudioAudioEngine();
    engine.setProject(createBlankSong('showtime', 120)); // 0.5s/beat -> 2s count-in + 8s loop

    const outcomes: RecordingOutcome[] = [];
    engine.onRecordingComplete((_member, outcome) => outcomes.push(outcome));

    await engine.startFourBarRecording('dinoDrummer');
    vi.advanceTimersByTime(2100); // enter bar 1
    engine.playDrum('kick', 115);
    expect(engine.getState().recordingNoteCount).toBe(1);

    // Advance across the rest of the 4 bars (8 seconds)
    vi.advanceTimersByTime(8100);

    expect(engine.getState().recordingMember).toBeNull();
    expect(engine.getState().isPlaying).toBe(true);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].kind).toBe('drumPattern');

    engine.dispose();
  });

  it('bounces a SongProject to a valid stereo 16-bit RIFF WAV Blob of expected length', async () => {
    const song = dinoStomp(); // 110 BPM
    const sampleRate = 22050;
    const blob = await bounceSongToWav(song, { loops: 2, sampleRate });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('audio/wav');

    // 2 loops x 16 beats @ 110 BPM = 17.4545 s + 1.5 s tail = ~18.9545 s
    const expectedSec = (32 * 60) / 110 + 1.5;
    const expectedFrames = Math.ceil(expectedSec * sampleRate);
    expect(blob.size).toBe(44 + expectedFrames * 4); // stereo 16-bit = 4 bytes/frame
  });

  it('schedules drums, bass, synth (including customSampler), and multi-clip Parrot FX on OfflineAudioContext', async () => {
    const { ctx, createdSources } = createMockAudioContext(22050);
    const renderedBuf = ctx.createBuffer(2, 4410, 22050);
    renderedBuf.getChannelData(0).fill(0.25);
    renderedBuf.getChannelData(1).fill(-0.25);

    const startRendering = vi.fn().mockResolvedValue(renderedBuf);
    class MockOfflineAudioContext {
      sampleRate: number;
      currentTime = 0;
      state = 'running';
      destination = ctx.destination;
      createBuffer = ctx.createBuffer;
      createGain = ctx.createGain;
      createOscillator = ctx.createOscillator;
      createBiquadFilter = ctx.createBiquadFilter;
      createBufferSource = ctx.createBufferSource;
      createDynamicsCompressor = ctx.createDynamicsCompressor;
      createWaveShaper = ctx.createWaveShaper;
      createConvolver = ctx.createConvolver;
      createStereoPanner = ctx.createStereoPanner;
      startRendering = startRendering;
      constructor(_ch: number, _len: number, sr: number) {
        this.sampleRate = sr;
      }
    }

    vi.stubGlobal('OfflineAudioContext', MockOfflineAudioContext);
    try {
      const song = dinoStomp();
      song.customSample = {
        id: 'samp-1',
        name: 'Meow',
        emoji: '🐱',
        filename: 'sample-1.wav',
        rootMidiNote: 60,
        detectedPitchHz: 261.63,
        loopEnabled: true,
        durationSec: 0.3,
      };
      song.synthNotes = [
        ...song.synthNotes,
        {
          id: 'custom-note-1',
          midiNote: 72,
          velocity: 110,
          startBeat: 1.0,
          durationBeats: 0.5,
          instrumentVoice: 'customSampler',
          layerID: null,
        },
      ];
      song.parrotClips = [
        {
          id: 'clip-1',
          name: 'Voice 1',
          filename: 'parrot-1.wav',
          startBeat: 2,
          repeatEveryBar: true,
          isQuickClip: true,
          fx: 'sillyRobot',
          isMuted: false,
          durationSec: 0.4,
        },
      ];

      const sampleWav = encodeWav([makeSine(261.63, 0.3, 22050)], 22050);
      const parrotWav = encodeWav([makeSine(330, 0.4, 22050)], 22050);

      const bounced = await bounceSongToWav(song, {
        loops: 2,
        sampleRate: 22050,
        customSampleBlob: sampleWav,
        parrotAudioBlobs: { 'parrot-1.wav': parrotWav },
      });

      expect(startRendering).toHaveBeenCalledTimes(1);
      expect(bounced.type).toBe('audio/wav');
      expect(bounced.size).toBe(44 + 4410 * 4);
      // Verify customSampler + repeatEveryBar (4x per loop x 2 loops = 8 parrot triggers) were scheduled
      const pitchedSamplerSources = createdSources.filter((s) => s.loop === true);
      expect(pitchedSamplerSources).toHaveLength(2); // 1 note x 2 loops
      const robotParrotSources = createdSources.filter((s) =>
        s.playbackRate.setValueAtTime.mock.calls.some(
          (args: unknown[]) =>
            typeof args[0] === 'number' &&
            Math.abs(args[0] - getParrotFxRate('sillyRobot')) < 1e-4
        )
      );
      expect(robotParrotSources).toHaveLength(8); // 4 bars x 2 loops
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('WebStudioAudioEngine — P0 Count-In Snap, Unlock Recovery, Mic Permission & Cancellations', () => {
  function createControllableAudioContextMock(initialState: 'running' | 'suspended' = 'suspended') {
    const { ctx } = createMockAudioContext(48000);
    const resumeBehavior: { fn: () => Promise<void> } = {
      fn: async () => {
        mockCtx.state = 'running';
      },
    };
    const mockCtx = {
      ...(ctx as unknown as Record<string, unknown>),
      state: initialState as string,
      onstatechange: null as (() => void) | null,
      resume: vi.fn(() => resumeBehavior.fn()),
      close: vi.fn(async () => {
        mockCtx.state = 'closed';
      }),
      createMediaStreamSource: vi.fn(() => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createScriptProcessor: vi.fn(() => ({
        onaudioprocess: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
    };
    class MockAudioContext {
      constructor() {
        return mockCtx;
      }
    }
    return { mockCtx, MockAudioContext, resumeBehavior };
  }

  it('snaps early notes and drum hits during count-in beat 4 (last half-beat before beat 0) to beat 0 / step 0', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T00:00:00.000Z'));

    const engine = createStudioAudioEngine();
    engine.setProject(createBlankSong('showtime', 120)); // 500 ms per beat -> 2000 ms count-in

    const outcomes: Array<{ member: string; outcome: RecordingOutcome }> = [];
    engine.onRecordingComplete((member, outcome) => {
      outcomes.push({ member, outcome });
    });

    // 1. Synth Unicorn early note during count-in beat 4 (-0.4 beats before beat 0)
    await engine.startFourBarRecording('synthUnicorn');
    vi.advanceTimersByTime(1800); // timelineBeat = -0.4 -> countInBeat === 4
    expect(engine.getState().countInBeat).toBe(4);

    engine.noteOn('synthUnicorn', 60, 110);
    expect(engine.getState().recordingNoteCount).toBe(1);
    vi.advanceTimersByTime(150); // still at -0.1 beats before beat 0
    engine.noteOff('synthUnicorn', 60);

    // Advance slightly past beat 0 and finish early
    vi.advanceTimersByTime(250);
    engine.finishRecordingEarly();

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].outcome.kind).toBe('melodicNotes');
    if (outcomes[0].outcome.kind === 'melodicNotes') {
      expect(outcomes[0].outcome.recordedNoteCount).toBe(1);
      expect(outcomes[0].outcome.notes).toHaveLength(1);
      expect(outcomes[0].outcome.notes[0].midiNote).toBe(60);
      expect(outcomes[0].outcome.notes[0].startBeat).toBe(0);
      expect(outcomes[0].outcome.notes[0].durationBeats).toBeGreaterThanOrEqual(0.25);
    }

    // 2. Bass Bear early note during count-in beat 4
    await engine.startFourBarRecording('bassBear');
    vi.advanceTimersByTime(1800); // timelineBeat = -0.4 -> countInBeat === 4
    expect(engine.getState().countInBeat).toBe(4);
    engine.noteOn('bassBear', 36, 108);
    expect(engine.getState().recordingNoteCount).toBe(1);
    vi.advanceTimersByTime(400); // crosses into beat 0.4
    engine.noteOff('bassBear', 36);
    engine.finishRecordingEarly();

    expect(outcomes).toHaveLength(2);
    if (outcomes[1].outcome.kind === 'melodicNotes') {
      expect(outcomes[1].outcome.recordedNoteCount).toBe(1);
      expect(outcomes[1].outcome.notes[0].startBeat).toBe(0);
    }

    // 3. Dino Drummer early hit during count-in beat 4 snaps to step 0
    await engine.startFourBarRecording('dinoDrummer');
    vi.advanceTimersByTime(1800); // timelineBeat = -0.4 -> countInBeat === 4
    expect(engine.getState().countInBeat).toBe(4);
    engine.playDrum('kick', 115);
    expect(engine.getState().recordingNoteCount).toBe(1);
    engine.finishRecordingEarly();

    expect(outcomes).toHaveLength(3);
    if (outcomes[2].outcome.kind === 'drumPattern') {
      expect(outcomes[2].outcome.recordedNoteCount).toBe(1);
      expect(outcomes[2].outcome.pattern.kick[0]).toBe(true);
    }

    // 4. Empty 4-bar auto-commit reports recordedNoteCount === 0 for empty-take detection
    await engine.startFourBarRecording('synthUnicorn');
    vi.advanceTimersByTime(10200); // 2s count-in + 8s 4-bar loop
    expect(outcomes).toHaveLength(4);
    if (outcomes[3].outcome.kind === 'melodicNotes') {
      expect(outcomes[3].outcome.recordedNoteCount).toBe(0);
    }

    engine.dispose();
  });

  it('tracks honest iOS/iPadOS AudioContext unlock and recovers cleanly from Safari interrupted state', async () => {
    const { mockCtx, MockAudioContext, resumeBehavior } =
      createControllableAudioContextMock('suspended');
    vi.stubGlobal('AudioContext', MockAudioContext);

    try {
      const engine = new WebStudioAudioEngine();
      expect(engine.getAudioContextState()).toBe('suspended');
      expect(engine.getState().isUnlocked).toBe(false);

      // First unlock attempt blocked by browser autoplay policy -> stays honest false
      resumeBehavior.fn = async () => {
        // Remains suspended
      };
      await engine.unlock();
      expect(engine.getState().isUnlocked).toBe(false);
      expect(engine.getAudioContextState()).toBe('suspended');

      // User gesture succeeds -> state becomes running -> isUnlocked flips true
      resumeBehavior.fn = async () => {
        mockCtx.state = 'running';
      };
      await engine.unlock();
      expect(engine.getState().isUnlocked).toBe(true);
      expect(engine.getAudioContextState()).toBe('running');

      // Simulate Safari iOS/iPadOS audio interruption (Siri/alarm/app switch)
      mockCtx.state = 'interrupted';
      mockCtx.onstatechange?.();
      expect(engine.getState().isUnlocked).toBe(false);
      expect(engine.getAudioContextState()).toBe('interrupted');

      // Next gesture resumes cleanly out of 'interrupted' -> 'running'
      mockCtx.resume.mockClear();
      await engine.unlock();
      expect(mockCtx.resume).toHaveBeenCalledTimes(1);
      expect(engine.getState().isUnlocked).toBe(true);
      expect(engine.getAudioContextState()).toBe('running');

      engine.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tracks isWaitingForMicPermission lifecycle and cleanly aborts on cancelCustomSampleRecording()', async () => {
    const { MockAudioContext } = createControllableAudioContextMock('running');
    vi.stubGlobal('AudioContext', MockAudioContext);

    let resolveGum: ((stream: MediaStream) => void) | null = null;
    let rejectGum: ((err: unknown) => void) | null = null;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve, reject) => {
          resolveGum = resolve;
          rejectGum = reject;
        })
    );
    const origMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      const engine = new WebStudioAudioEngine();

      // Case 1: Pending getUserMedia -> isWaitingForMicPermission true -> resolves -> false -> cancel stops tracks
      const stopTrack1 = vi.fn();
      const fakeStream1 = {
        getTracks: () => [{ stop: stopTrack1 }],
      } as unknown as MediaStream;

      const startPromise1 = engine.startCustomSampleRecording(4);
      await Promise.resolve();
      await Promise.resolve();

      expect(engine.getState().isSamplingCustomSound).toBe(true);
      expect(engine.getState().isWaitingForMicPermission).toBe(true);

      resolveGum!(fakeStream1);
      await startPromise1;

      expect(engine.getState().isSamplingCustomSound).toBe(true);
      expect(engine.getState().isWaitingForMicPermission).toBe(false);

      engine.cancelCustomSampleRecording();
      expect(stopTrack1).toHaveBeenCalled();
      expect(engine.getState().isSamplingCustomSound).toBe(false);
      expect(engine.getState().isWaitingForMicPermission).toBe(false);
      expect(engine.getState().sampleRecordingProgress).toBe(0);

      // Case 2: Cancel BEFORE permission resolves -> late stream tracks stopped immediately
      const stopTrack2 = vi.fn();
      const fakeStream2 = {
        getTracks: () => [{ stop: stopTrack2 }],
      } as unknown as MediaStream;

      const startPromise2 = engine.startCustomSampleRecording(4);
      await Promise.resolve();
      await Promise.resolve();
      expect(engine.getState().isWaitingForMicPermission).toBe(true);

      engine.cancelCustomSampleRecording();
      expect(engine.getState().isSamplingCustomSound).toBe(false);
      expect(engine.getState().isWaitingForMicPermission).toBe(false);

      resolveGum!(fakeStream2);
      await startPromise2;
      expect(stopTrack2).toHaveBeenCalled();
      expect(engine.getState().isSamplingCustomSound).toBe(false);
      expect(engine.getState().isWaitingForMicPermission).toBe(false);

      // Case 3: Permission denied -> resets both flags and reports friendly issue
      const startPromise3 = engine.startCustomSampleRecording(4);
      await Promise.resolve();
      await Promise.resolve();
      expect(engine.getState().isWaitingForMicPermission).toBe(true);

      rejectGum!({ name: 'NotAllowedError' });
      await startPromise3;
      expect(engine.getState().isWaitingForMicPermission).toBe(false);
      expect(engine.getState().isSamplingCustomSound).toBe(false);
      expect(engine.getState().customSampleIssue).toContain('Microphone access was blocked');

      engine.dispose();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: origMediaDevices,
      });
      vi.unstubAllGlobals();
    }
  });

  it('honors cancelParrotRecording({ resumePlayback: false }) without restarting the old backing track', async () => {
    const { MockAudioContext } = createControllableAudioContextMock('running');
    vi.stubGlobal('AudioContext', MockAudioContext);

    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    const origMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      const engine = new WebStudioAudioEngine();
      engine.setProject(dinoStomp());

      // Start playback, then start Quick Parrot recording (which pauses playback)
      await engine.startTransport();
      expect(engine.getState().isPlaying).toBe(true);

      await engine.startParrotRecording({ mode: 'quick', maxSeconds: 6 });
      expect(engine.getState().isRecordingParrot).toBe(true);
      expect(engine.getState().isPlaying).toBe(false);
      expect(engine.getState().isWaitingForMicPermission).toBe(false);

      // Tab-switch cancel with resumePlayback: false MUST NOT restart playback!
      engine.cancelParrotRecording({ resumePlayback: false });
      await Promise.resolve();
      expect(engine.getState().isRecordingParrot).toBe(false);
      expect(engine.getState().isPlaying).toBe(false);
      expect(stopTrack).toHaveBeenCalled();

      // Default cancelParrotRecording() still resumes playback when it was playing before
      await engine.startTransport();
      expect(engine.getState().isPlaying).toBe(true);
      await engine.startParrotRecording({ mode: 'quick', maxSeconds: 6 });
      expect(engine.getState().isPlaying).toBe(false);

      engine.cancelParrotRecording();
      await Promise.resolve();
      await Promise.resolve();
      expect(engine.getState().isRecordingParrot).toBe(false);
      expect(engine.getState().isPlaying).toBe(true);

      engine.dispose();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: origMediaDevices,
      });
      vi.unstubAllGlobals();
    }
  });

  it('lazy-loads MP3 SFX on demand via SfxPadMeta and serves repeat taps from cache', async () => {
    const { ctx, createdSources } = createMockAudioContext(44100);
    const wavBuf = encodeWavBuffer([makeSine(440, 0.05, 44100)], 44100);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => wavBuf.slice(0),
    }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const player = new AssetPlayer();
      const audioCtx = ctx as unknown as AudioContext;
      player.playSfx(audioCtx, audioCtx.destination, 'dinoRoar');
      await new Promise((r) => setTimeout(r, 15));

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/assets/sfx/dino-roar.mp3');
      expect(createdSources.length).toBeGreaterThanOrEqual(1);

      // Second tap uses cache with zero extra fetch
      player.playSfx(audioCtx, audioCtx.destination, 'dinoRoar');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(createdSources.length).toBeGreaterThanOrEqual(2);

      player.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sets navigator.audioSession.type to playback on unlock (bypassing iPhone Silent Mode) and restores playback after mic capture', async () => {
    const fakeSession = { type: 'auto' as string };
    const origAudioSession = Object.getOwnPropertyDescriptor(
      navigator,
      'audioSession'
    );
    const origMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices'
    );

    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: fakeSession,
    });

    const { ctx } = createMockAudioContext(48000);
    const liveMockCtx = {
      ...(ctx as unknown as Record<string, unknown>),
      state: 'suspended',
      onstatechange: null as (() => void) | null,
      resume: vi.fn(async function (this: { state: string }) {
        this.state = 'running';
      }),
      close: vi.fn(async () => {}),
      createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
      createScriptProcessor: () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        onaudioprocess: null,
      }),
    };
    const FakeAudioContext = vi.fn(function () {
      return liveMockCtx;
    });
    vi.stubGlobal('AudioContext', FakeAudioContext);

    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopTrack }],
        })),
      },
    });

    try {
      const engine = new WebStudioAudioEngine();
      await engine.unlock();
      expect(fakeSession.type).toBe('playback');
      expect(engine.getAudioContextState()).toBe('running');

      // Starting mic recording switches cleanly to play-and-record
      await engine.startParrotRecording({ mode: 'quick', maxSeconds: 4 });
      expect(fakeSession.type).toBe('play-and-record');

      // Cancelling mic recording switches immediately back to playback
      engine.cancelParrotRecording({ resumePlayback: false });
      expect(fakeSession.type).toBe('playback');

      // Silent WAV data URI is valid RIFF PCM silence
      const dataUri = getSilentWavDataUri();
      expect(dataUri.startsWith('data:audio/wav;base64,')).toBe(true);
      const bin = atob(dataUri.split(',')[1]);
      const rawBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        rawBytes[i] = bin.charCodeAt(i);
      }
      const parsedSilent = parseWavPcm(rawBytes.buffer);
      expect(parsedSilent).not.toBeNull();
      expect(parsedSilent!.channels[0].length).toBeGreaterThan(100);

      // Helper direct checks
      expect(setPreferredAudioSession('playback')).toBe(true);
      expect(() =>
        kickWebAudioContextSync(ctx as unknown as AudioContext)
      ).not.toThrow();

      engine.dispose();
    } finally {
      if (origAudioSession) {
        Object.defineProperty(navigator, 'audioSession', origAudioSession);
      } else {
        delete (navigator as unknown as Record<string, unknown>).audioSession;
      }
      if (origMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', origMediaDevices);
      }
      vi.unstubAllGlobals();
    }
  });

  it('steals autoReleaseDurationSec melodic voices immediately on Stop and ignores non-recordable drum auditions', async () => {
    // 1. scheduleMelodicNote.steal() stops voices even if an auto-release was pre-scheduled
    const { ctx, createdOscs } = createMockAudioContext(44100);
    const bus = createMasterBus(ctx, ctx.destination, true);
    const handle = scheduleMelodicNote(ctx, bus.input, {
      patch: 'sparkleKeytar',
      midiNote: 64,
      velocity: 100,
      startTime: 0.1,
      durationSec: 2.0,
    });
    expect(createdOscs.length).toBeGreaterThan(0);
    const stopCallsBefore = createdOscs[0].stop.mock.calls.length;
    handle.steal(0.15);
    expect(createdOscs[0].stop.mock.calls.length).toBeGreaterThan(stopCallsBefore);

    // 2. Non-recordable drum auditions (step-grid edits / Practice metronome) never pollute active drum recording
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T00:00:00.000Z'));
    const engine = createStudioAudioEngine();
    engine.setProject(createBlankSong('showtime', 120));

    await engine.startFourBarRecording('dinoDrummer');
    vi.advanceTimersByTime(2100); // past 4-beat count-in
    engine.playDrum('snare', 100, { recordable: false });
    expect(engine.getState().recordingNoteCount).toBe(0);

    engine.playDrum('kick', 110); // default recordable = true
    expect(engine.getState().recordingNoteCount).toBe(1);
    engine.cancelRecording();
    engine.dispose();
    vi.useRealTimers();
  });
});
