import type { MicPitchEvent, MicPitchStatus } from '../core/audioContract';
import { friendlyMicErrorMessage } from './MicCapture';
import { computeCenteredRms, detectWindowPitchYin } from './SampleProcessor';

export interface MicPitchConfig {
  pollIntervalMs?: number;
  stabilityDurationMs?: number;
  onsetRmsThreshold?: number;
  releaseRmsThreshold?: number;
  minHz?: number;
  maxHz?: number;
  yinThreshold?: number;
}

/**
 * Real-time YIN acoustic pitch listener built on `AnalyserNode.getFloatTimeDomainData`.
 * Includes RMS noise gating, 80 ms stability debounce (so sustained notes never machine-gun),
 * and a speaker-feedback suppression window (`suppressFor`) for Practice & Free Play.
 */
export class MicPitchListener {
  private readonly pollIntervalMs: number;
  private readonly stabilityDurationMs: number;
  private readonly onsetRmsThreshold: number;
  private readonly releaseRmsThreshold: number;
  private readonly minHz: number;
  private readonly maxHz: number;
  private readonly yinThreshold: number;

  private sessionToken = 0;
  private status: MicPitchStatus = 'off';
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleBuffer: Float32Array<ArrayBuffer> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private onPitch: ((event: MicPitchEvent) => void) | null = null;
  private onStatusChange: ((status: MicPitchStatus, message?: string) => void) | null =
    null;

  // Stability debounce & speaker-feedback suppression state
  private suppressUntilMs = 0;
  private activeMidiNote: number | null = null;
  private activeContinuousMidi: number | null = null;
  private candidateContinuousMidi: number | null = null;
  private candidateFrequencyHz = 0;
  private candidateConfidence = 0;
  private candidatePeakRms = 0;
  private candidateStartedAtMs = 0;
  private candidateFrames = 0;
  private silentFrames = 0;

  constructor(config: MicPitchConfig = {}) {
    this.pollIntervalMs = config.pollIntervalMs ?? 25;
    this.stabilityDurationMs = config.stabilityDurationMs ?? 80;
    this.onsetRmsThreshold = config.onsetRmsThreshold ?? 0.015;
    this.releaseRmsThreshold = config.releaseRmsThreshold ?? 0.008;
    this.minHz = config.minHz ?? 80;
    this.maxHz = config.maxHz ?? 1400;
    this.yinThreshold = config.yinThreshold ?? 0.15;
  }

  get currentStatus(): MicPitchStatus {
    return this.status;
  }

  get isListening(): boolean {
    return this.status === 'listening';
  }

  /**
   * Mutes pitch detection briefly whenever the app plays speaker output (notes, SFX, callouts)
   * so speakers never falsely trigger mic pitch notes.
   */
  suppressFor(durationMs: number): void {
    if (durationMs <= 0) return;
    const until = Date.now() + durationMs;
    if (until > this.suppressUntilMs) {
      this.suppressUntilMs = until;
    }
    this.resetTrackingState();
  }

  async start(
    ctx: AudioContext | null,
    onPitch: (event: MicPitchEvent) => void,
    onStatusChange?: (status: MicPitchStatus, message?: string) => void
  ): Promise<void> {
    this.stop();
    this.sessionToken += 1;
    const token = this.sessionToken;
    this.onPitch = onPitch;
    this.onStatusChange = onStatusChange ?? null;
    this.resetTrackingState();

    if (
      !ctx ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.setStatus(
        'unavailable',
        'Microphone pitch detection is not available in this browser — tap the keys to play!'
      );
      return;
    }

    this.setStatus('starting');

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
      if (this.sessionToken !== token) return;
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError'
      ) {
        this.setStatus('permissionDenied', friendlyMicErrorMessage(err));
      } else {
        this.setStatus('unavailable', friendlyMicErrorMessage(err));
      }
      return;
    }

    if (this.sessionToken !== token) {
      this.stopStreamTracks(stream);
      return;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Proceed even if resume awaits another gesture
      }
    }

    if (this.sessionToken !== token) {
      this.stopStreamTracks(stream);
      return;
    }

    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;

      // Never connect analyser to ctx.destination so there is zero speaker feedback
      source.connect(analyser);

      this.stream = stream;
      this.sourceNode = source;
      this.analyser = analyser;
      this.sampleBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

      this.setStatus('listening');

      const sampleRate = ctx.sampleRate || 48000;
      this.pollTimer = setInterval(() => {
        if (this.sessionToken !== token || !this.analyser || !this.sampleBuffer) {
          return;
        }
        this.analyser.getFloatTimeDomainData(this.sampleBuffer);
        this.processFrame(this.sampleBuffer, sampleRate, Date.now());
      }, this.pollIntervalMs);
    } catch (err) {
      this.stopStreamTracks(stream);
      this.setStatus('unavailable', friendlyMicErrorMessage(err));
    }
  }

  stop(): void {
    this.sessionToken += 1;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sourceNode = null;
    }
    this.analyser = null;
    this.sampleBuffer = null;
    if (this.stream) {
      this.stopStreamTracks(this.stream);
      this.stream = null;
    }
    this.resetTrackingState();
    if (this.status !== 'off') {
      this.setStatus('off');
    }
    this.onPitch = null;
    this.onStatusChange = null;
  }

  /**
   * Evaluates one time-domain window through the RMS gate, YIN detector, and 80 ms debounce filter.
   * Exposed publicly so unit tests can verify stability and suppression deterministically.
   */
  processFrame(
    samples: Float32Array,
    sampleRate: number,
    nowMs = Date.now()
  ): MicPitchEvent | null {
    if (nowMs < this.suppressUntilMs) {
      this.resetTrackingState();
      return null;
    }

    const rms = computeCenteredRms(samples);
    const requiredRms =
      this.activeMidiNote === null ? this.onsetRmsThreshold : this.releaseRmsThreshold;

    if (rms < requiredRms) {
      return this.handleMiss();
    }

    const frame = detectWindowPitchYin(samples, sampleRate, {
      minHz: this.minHz,
      maxHz: this.maxHz,
      yinThreshold: this.yinThreshold,
      minRms: this.releaseRmsThreshold,
    });

    if (!frame || frame.confidence < 0.78) {
      return this.handleMiss();
    }

    // If the same note is already sounding, hold it smoothly without re-triggering
    if (this.activeMidiNote !== null && this.activeContinuousMidi !== null) {
      const diff = Math.abs(frame.continuousMidi - this.activeContinuousMidi);
      if (diff <= 0.45 || (frame.midiNote === this.activeMidiNote && diff <= 0.6)) {
        this.silentFrames = 0;
        this.clearCandidate();
        this.activeContinuousMidi =
          this.activeContinuousMidi * 0.8 + frame.continuousMidi * 0.2;
        return null;
      }
    }

    // Require onset energy to lock onto a brand-new note
    if (this.activeMidiNote === null && rms < this.onsetRmsThreshold) {
      this.clearCandidate();
      return null;
    }

    // Accumulate candidate stability for >= stabilityDurationMs (80 ms)
    if (
      this.candidateContinuousMidi !== null &&
      Math.abs(frame.continuousMidi - this.candidateContinuousMidi) <= 0.45
    ) {
      this.candidateFrames += 1;
      this.candidateContinuousMidi =
        (this.candidateContinuousMidi + frame.continuousMidi) * 0.5;
      this.candidateFrequencyHz = frame.frequencyHz;
      this.candidateConfidence = Math.max(this.candidateConfidence, frame.confidence);
      this.candidatePeakRms = Math.max(this.candidatePeakRms, frame.rms);
    } else {
      this.candidateContinuousMidi = frame.continuousMidi;
      this.candidateFrequencyHz = frame.frequencyHz;
      this.candidateConfidence = frame.confidence;
      this.candidatePeakRms = frame.rms;
      this.candidateStartedAtMs = nowMs;
      this.candidateFrames = 1;
    }

    const elapsedMs = nowMs - this.candidateStartedAtMs;
    if (elapsedMs >= this.stabilityDurationMs && this.candidateFrames >= 2) {
      const confirmedContinuous = this.candidateContinuousMidi;
      const confirmedMidi = Math.min(
        Math.max(Math.round(confirmedContinuous), 0),
        127
      );
      const centsOffset = (confirmedContinuous - confirmedMidi) * 100;
      const event: MicPitchEvent = {
        frequencyHz: this.candidateFrequencyHz,
        midiNote: confirmedMidi,
        centsOffset,
        confidence: this.candidateConfidence,
        rmsLevel: this.candidatePeakRms,
        timestampMs: nowMs,
      };

      this.clearCandidate();
      this.silentFrames = 0;

      if (confirmedMidi === this.activeMidiNote) {
        this.activeContinuousMidi = confirmedContinuous;
        return null;
      }

      this.activeMidiNote = confirmedMidi;
      this.activeContinuousMidi = confirmedContinuous;
      this.onPitch?.(event);
      return event;
    }

    return null;
  }

  private handleMiss(): null {
    this.clearCandidate();
    if (this.activeMidiNote !== null) {
      this.silentFrames += 1;
      if (this.silentFrames >= 3) {
        this.activeMidiNote = null;
        this.activeContinuousMidi = null;
        this.silentFrames = 0;
      }
    }
    return null;
  }

  private clearCandidate(): void {
    this.candidateContinuousMidi = null;
    this.candidateFrequencyHz = 0;
    this.candidateConfidence = 0;
    this.candidatePeakRms = 0;
    this.candidateStartedAtMs = 0;
    this.candidateFrames = 0;
  }

  private resetTrackingState(): void {
    this.activeMidiNote = null;
    this.activeContinuousMidi = null;
    this.silentFrames = 0;
    this.clearCandidate();
  }

  private setStatus(status: MicPitchStatus, message?: string): void {
    this.status = status;
    this.onStatusChange?.(status, message);
  }

  private stopStreamTracks(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore track stop errors
      }
    }
  }
}
