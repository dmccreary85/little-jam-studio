/**
 * Bulletproof browser microphone PCM capture for Little Jam Studio Web:
 * - Requests mic with `{ echoCancellation: true, noiseSuppression: false, autoGainControl: false }`
 * - Synchronously resets buffers BEFORE arming to eliminate stale-buffer bugs
 * - Uses inline Blob URL `AudioWorkletNode` with automatic `ScriptProcessorNode` fallback
 *   so capture works reliably across Safari iPadOS/iOS, Chrome, Edge, and Firefox
 * - Streams live normalized `micInputLevel` (0..1) and 32-bar `activeWaveform` telemetry
 */

export const MIC_WAVEFORM_BARS = 32;

export interface MicTelemetry {
  micInputLevel: number;
  waveform: number[];
  progress: number;
  elapsedSec: number;
}

export interface MicCaptureOptions {
  maxDurationSec: number;
  /** 'progress' paints left-to-right across 32 bars; 'rolling' scrolls like a live tape meter. */
  waveformMode?: 'progress' | 'rolling';
  onTelemetry?: (telemetry: MicTelemetry) => void;
  onMaxDurationReached?: () => void;
}

export interface MicCaptureOutput {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
}

const WORKLET_PROCESSOR_NAME = 'little-jam-mic-capture';
const WORKLET_CODE = `
class LittleJamMicCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const ch0 = input[0];
      const copy = new Float32Array(ch0.length);
      copy.set(ch0);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('${WORKLET_PROCESSOR_NAME}', LittleJamMicCaptureProcessor);
`;

const registeredWorkletContexts = new WeakSet<AudioContext>();

export function friendlyMicErrorMessage(err: unknown): string {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const message =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message)
      : '';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return 'Microphone access was blocked — allow the mic in your browser settings to record!';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Another app is using the microphone right now — try closing it and tapping again.';
  }
  if (name === 'OverconstrainedError') {
    return 'Could not open the microphone with those settings — try again!';
  }
  if (message) {
    return message;
  }
  return 'Microphone recording is not available right now.';
}

export function normalizeMicRms(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0.00001) return 0;
  return Math.min(Math.max((20 * Math.log10(rms) + 50) / 44, 0), 1);
}

export class MicCapture {
  private sessionToken = 0;
  private capturing = false;
  private reachedMax = false;
  private sampleRate = 48000;
  private maxSamples = 0;
  private maxDurationSec = 4;
  private waveformMode: 'progress' | 'rolling' = 'progress';

  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private syncMarkSample = 0;
  private currentLevel = 0;
  private waveformBars: number[] = Array.from({ length: MIC_WAVEFORM_BARS }, () => 0);

  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private silentSink: GainNode | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;

  private onTelemetry: ((telemetry: MicTelemetry) => void) | null = null;
  private onMaxDurationReached: (() => void) | null = null;

  get isCapturing(): boolean {
    return this.capturing;
  }

  get hasReachedMaxDuration(): boolean {
    return this.reachedMax;
  }

  get currentSampleRate(): number {
    return this.sampleRate;
  }

  get capturedSampleCount(): number {
    return this.totalSamples;
  }

  /**
   * Synchronously clears all buffered PCM chunks and telemetry BEFORE arming a new take.
   * Prevents stale audio from a previous capture from leaking into the next take.
   */
  resetBufferSync(): void {
    this.chunks = [];
    this.totalSamples = 0;
    this.syncMarkSample = 0;
    this.reachedMax = false;
    this.currentLevel = 0;
    this.waveformBars = Array.from({ length: MIC_WAVEFORM_BARS }, () => 0);
  }

  /** Marks the exact sample offset where a 4-bar synced pass begins (beat 0 after count-in). */
  markSyncStart(): void {
    this.syncMarkSample = this.totalSamples;
    this.waveformBars = Array.from({ length: MIC_WAVEFORM_BARS }, () => 0);
  }

  /**
   * Arms the microphone and begins capturing clean mono Float32 PCM.
   * Throws a descriptive kid/parent-friendly Error if mic permission is denied or unavailable.
   */
  async start(ctx: AudioContext, options: MicCaptureOptions): Promise<void> {
    // 1. Cleanly tear down any previous session and synchronously wipe buffers FIRST
    this.teardownHardware();
    this.sessionToken += 1;
    const token = this.sessionToken;
    this.resetBufferSync();

    this.sampleRate = ctx.sampleRate || 48000;
    this.maxDurationSec = Math.max(0.5, options.maxDurationSec);
    this.maxSamples = Math.round(this.maxDurationSec * this.sampleRate);
    this.waveformMode = options.waveformMode ?? 'progress';
    this.onTelemetry = options.onTelemetry ?? null;
    this.onMaxDurationReached = options.onMaxDurationReached ?? null;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new Error(
        'Microphone recording is not supported in this browser (HTTPS required).'
      );
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (err) {
      throw new Error(friendlyMicErrorMessage(err));
    }

    // If cancelled or superseded while waiting on the browser mic prompt, release immediately
    if (this.sessionToken !== token) {
      this.stopStreamTracks(stream);
      return;
    }

    const ctxState = String(ctx.state);
    if (ctxState === 'suspended' || ctxState === 'interrupted') {
      try {
        await ctx.resume();
      } catch {
        // Continue; some browsers allow mic graph creation while resuming
      }
    }

    if (this.sessionToken !== token) {
      this.stopStreamTracks(stream);
      return;
    }

    this.stream = stream;
    this.sampleRate = ctx.sampleRate || 48000;
    this.maxSamples = Math.round(this.maxDurationSec * this.sampleRate);

    const source = ctx.createMediaStreamSource(stream);
    this.sourceNode = source;

    // Silent sink guarantees browsers keep pulling audio frames without speaker feedback
    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;
    silentSink.connect(ctx.destination);
    this.silentSink = silentSink;

    // Prefer modern AudioWorklet (inline Blob URL) and fall back cleanly to ScriptProcessorNode
    const workletReady = await this.tryAttachAudioWorklet(ctx, source, silentSink, token);
    if (this.sessionToken !== token) {
      this.teardownHardware();
      return;
    }

    if (!workletReady) {
      this.attachScriptProcessor(ctx, source, silentSink, token);
    }

    this.capturing = true;

    // Wall-clock safety guard in case audio callbacks pause on a backgrounded tab
    this.maxTimer = setTimeout(() => {
      if (this.sessionToken !== token || !this.capturing) return;
      this.finishAtMaxDuration();
    }, Math.round((this.maxDurationSec + 0.35) * 1000));
  }

  /** Stops recording, releases the mic stream, and returns the captured mono PCM buffer. */
  stop(): MicCaptureOutput {
    this.sessionToken += 1;
    this.capturing = false;
    this.teardownHardware();

    const samples = this.concatChunks(0, this.totalSamples);
    const sampleRate = this.sampleRate;
    const durationSec = sampleRate > 0 ? samples.length / sampleRate : 0;

    return { samples, sampleRate, durationSec };
  }

  /** Stops recording and extracts audio starting from `markSyncStart()`, capped to `maxFrames`. */
  stopAndExtractSinceSyncMark(maxFrames?: number): MicCaptureOutput {
    this.sessionToken += 1;
    this.capturing = false;
    this.teardownHardware();

    const startOffset = Math.min(this.syncMarkSample, this.totalSamples);
    const available = Math.max(0, this.totalSamples - startOffset);
    const count =
      maxFrames !== undefined ? Math.min(available, Math.max(0, maxFrames)) : available;
    const samples = this.concatChunks(startOffset, count);
    const sampleRate = this.sampleRate;
    const durationSec = sampleRate > 0 ? samples.length / sampleRate : 0;

    return { samples, sampleRate, durationSec };
  }

  /** Cancels capture immediately and discards buffered samples. */
  cancel(): void {
    this.sessionToken += 1;
    this.capturing = false;
    this.teardownHardware();
    this.resetBufferSync();
  }

  private async tryAttachAudioWorklet(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    sink: GainNode,
    token: number
  ): Promise<boolean> {
    if (
      !ctx.audioWorklet ||
      typeof ctx.audioWorklet.addModule !== 'function' ||
      typeof AudioWorkletNode !== 'function' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return false;
    }

    try {
      if (!registeredWorkletContexts.has(ctx)) {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
          registeredWorkletContexts.add(ctx);
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      if (this.sessionToken !== token) return false;

      const worklet = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
      });
      worklet.port.onmessage = (event: MessageEvent) => {
        if (this.sessionToken !== token || !this.capturing) return;
        const data = event.data;
        if (data instanceof Float32Array && data.length > 0) {
          this.handlePcmBlock(data);
        }
      };

      source.connect(worklet);
      worklet.connect(sink);
      this.workletNode = worklet;
      return true;
    } catch {
      return false;
    }
  }

  private attachScriptProcessor(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    sink: GainNode,
    token: number
  ): void {
    const createScript = (
      ctx as AudioContext & {
        createScriptProcessor?: (
          bufferSize?: number,
          numberOfInputChannels?: number,
          numberOfOutputChannels?: number
        ) => ScriptProcessorNode;
      }
    ).createScriptProcessor;

    if (typeof createScript !== 'function') {
      throw new Error('This browser does not support Web Audio microphone capture.');
    }

    const processor = createScript.call(ctx, 2048, 1, 1);
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (this.sessionToken !== token || !this.capturing) return;
      const input = event.inputBuffer.getChannelData(0);
      if (input.length === 0) return;
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.handlePcmBlock(copy);
    };

    source.connect(processor);
    processor.connect(sink);
    this.scriptNode = processor;
  }

  private handlePcmBlock(block: Float32Array): void {
    const remaining = this.maxSamples - this.totalSamples;
    if (remaining <= 0) {
      this.finishAtMaxDuration();
      return;
    }

    const accepted = block.length > remaining ? block.subarray(0, remaining) : block;
    const stored =
      accepted.length === block.length ? block : new Float32Array(accepted);
    this.chunks.push(stored);
    this.totalSamples += stored.length;

    // Measure RMS and peak for live meter + 32-bar waveform
    let sqSum = 0;
    let peak = 0;
    for (let i = 0; i < stored.length; i++) {
      const v = Number.isFinite(stored[i]) ? stored[i] : 0;
      sqSum += v * v;
      const mag = Math.abs(v);
      if (mag > peak) peak = mag;
    }
    const rms = Math.sqrt(sqSum / stored.length);
    const instantLevel = normalizeMicRms(rms);
    this.currentLevel = Math.max(instantLevel, this.currentLevel * 0.85);
    if (this.currentLevel < 0.005) this.currentLevel = 0;

    const progress =
      this.maxSamples > 0
        ? Math.min(1, Math.max(0, (this.totalSamples - this.syncMarkSample) / this.maxSamples))
        : 0;
    const barAmp = Math.min(1, Math.sqrt(peak));

    if (this.waveformMode === 'rolling') {
      this.waveformBars.shift();
      this.waveformBars.push(barAmp);
    } else {
      const barIdx = Math.min(
        MIC_WAVEFORM_BARS - 1,
        Math.max(0, Math.floor(progress * MIC_WAVEFORM_BARS))
      );
      this.waveformBars[barIdx] = Math.max(this.waveformBars[barIdx], barAmp);
    }

    this.onTelemetry?.({
      micInputLevel: this.currentLevel,
      waveform: [...this.waveformBars],
      progress,
      elapsedSec: this.totalSamples / this.sampleRate,
    });

    if (this.totalSamples >= this.maxSamples) {
      this.finishAtMaxDuration();
    }
  }

  private finishAtMaxDuration(): void {
    if (!this.capturing) return;
    this.capturing = false;
    this.reachedMax = true;
    this.teardownHardware();
    this.onTelemetry?.({
      micInputLevel: 0,
      waveform: [...this.waveformBars],
      progress: 1,
      elapsedSec: this.totalSamples / this.sampleRate,
    });
    this.onMaxDurationReached?.();
  }

  private concatChunks(startSample: number, count: number): Float32Array {
    if (count <= 0 || this.chunks.length === 0) {
      return new Float32Array(0);
    }

    const out = new Float32Array(count);
    let written = 0;
    let cursor = 0;

    for (const chunk of this.chunks) {
      const chunkStart = cursor;
      const chunkEnd = cursor + chunk.length;
      cursor = chunkEnd;

      if (chunkEnd <= startSample) continue;
      if (written >= count) break;

      const copyFrom = Math.max(0, startSample - chunkStart);
      const copyLen = Math.min(chunk.length - copyFrom, count - written);
      out.set(chunk.subarray(copyFrom, copyFrom + copyLen), written);
      written += copyLen;
    }

    return out;
  }

  private teardownHardware(): void {
    if (this.maxTimer !== null) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.onaudioprocess = null;
        this.scriptNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.scriptNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sourceNode = null;
    }
    if (this.silentSink) {
      try {
        this.silentSink.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.silentSink = null;
    }
    if (this.stream) {
      this.stopStreamTracks(this.stream);
      this.stream = null;
    }
  }

  private stopStreamTracks(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore stop errors
      }
    }
  }
}
