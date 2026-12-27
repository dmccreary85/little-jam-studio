import {
  BEATS_PER_BAR,
  BPM_MAX,
  LOOP_BARS,
  TOTAL_LOOP_BEATS,
  wrappedBeat,
} from '../core/models';
import type { ParrotClipEntry, ParrotVoiceFX } from '../core/types';

/** Exact pitch-shift offsets in cents for each Silly Parrot voice effect. */
export const PARROT_FX_PITCH_CENTS: Record<ParrotVoiceFX, number> = {
  normal: 0,
  squeakyParrot: 700,
  sillyRobot: -150,
  giantDino: -600,
};

/** Exact playback-rate multiplier for each Silly Parrot voice effect. */
export function getParrotFxRate(fx: ParrotVoiceFX): number {
  const cents = PARROT_FX_PITCH_CENTS[fx] ?? 0;
  return Math.pow(2, cents / 1200);
}

/**
 * Returns all beat triggers in `[0, 16)` where `clip` should sound within a 4-bar loop.
 * - `repeatEveryBar === true`: triggers at `startBeat % 4` in bars 0, 1, 2, 3.
 * - `repeatEveryBar === false`: triggers once at `wrappedBeat(startBeat)`.
 */
export function getParrotTriggerBeats(
  clip: Pick<ParrotClipEntry, 'startBeat' | 'repeatEveryBar'>
): number[] {
  const start = wrappedBeat(clip.startBeat);
  if (clip.repeatEveryBar) {
    const offsetInBar = start % BEATS_PER_BAR;
    return Array.from({ length: LOOP_BARS }, (_, bar) => offsetInBar + bar * BEATS_PER_BAR);
  }
  return [start];
}

export interface ScheduledParrotPlayback {
  stop: () => void;
}

export interface ScheduleParrotOptions {
  fx: ParrotVoiceFX;
  startTime: number;
  maxDurationSec?: number;
  isQuickClip?: boolean;
  loopDurationSec?: number;
  gain?: number;
}

/**
 * Schedules a single Silly Parrot `AudioBuffer` with its individual `ParrotVoiceFX`
 * on BOTH live `AudioContext` and `OfflineAudioContext`.
 *
 * FX recipes:
 * - `normal`: rate `1.0`
 * - `squeakyParrot`: rate `2^(700/1200)` (~1.498) + gentle high-shelf sparkle
 * - `sillyRobot`: rate `2^(-150/1200)` (~0.917) + 45 Hz sine ring-modulation + bandpass presence
 * - `giantDino`: rate `2^(-600/1200)` (~0.707) + warm low-shelf boost
 */
export function scheduleParrotClipNode(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  options: ScheduleParrotOptions
): ScheduledParrotPlayback {
  const t = Math.max(options.startTime, ctx.currentTime);
  const fxRate = getParrotFxRate(options.fx);

  // Quick clips always keep natural FX speed. Full 4-bar sync takes scale gently if BPM shifted.
  let rate = fxRate;
  const minFourBarSec = (TOTAL_LOOP_BEATS * 60) / BPM_MAX;
  if (
    options.isQuickClip === false &&
    options.loopDurationSec &&
    options.loopDurationSec > 0 &&
    buffer.duration >= minFourBarSec * 0.8
  ) {
    const tempoRatio = buffer.duration / options.loopDurationSec;
    if (Math.abs(tempoRatio - 1) > 0.03) {
      const clampedTempo = Math.min(Math.max(tempoRatio, 0.5), 2.0);
      rate = fxRate * clampedTempo;
    }
  }
  rate = Math.min(Math.max(rate, 0.25), 4.0);

  const naturalPlayDuration = buffer.duration / rate;
  const playDuration =
    options.maxDurationSec !== undefined
      ? Math.min(naturalPlayDuration, Math.max(0.03, options.maxDurationSec))
      : naturalPlayDuration;

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(rate, t);

  const outGain = ctx.createGain();
  const targetGain = options.gain ?? 0.92;
  outGain.gain.setValueAtTime(0.0001, t);
  outGain.gain.linearRampToValueAtTime(targetGain, t + 0.005);

  const fadeOutSec = Math.min(0.015, playDuration * 0.25);
  const endTime = t + playDuration;
  if (playDuration > fadeOutSec + 0.006) {
    outGain.gain.setValueAtTime(targetGain, endTime - fadeOutSec);
    outGain.gain.linearRampToValueAtTime(0.0001, endTime);
  }
  outGain.connect(destination);

  const stoppables: AudioScheduledSourceNode[] = [source];

  switch (options.fx) {
    case 'normal': {
      source.connect(outGain);
      break;
    }

    case 'squeakyParrot': {
      const sparkle = ctx.createBiquadFilter();
      sparkle.type = 'highshelf';
      sparkle.frequency.value = 2800;
      sparkle.gain.value = 4.5;
      source.connect(sparkle);
      sparkle.connect(outGain);
      break;
    }

    case 'sillyRobot': {
      // Metallic ring-modulation: 45 Hz sine modulating GainNode.gain + bandpass presence
      const ringCarrier = ctx.createGain();
      ringCarrier.gain.setValueAtTime(0.28, t);

      const ringOsc = ctx.createOscillator();
      ringOsc.type = 'sine';
      ringOsc.frequency.setValueAtTime(45, t);

      const ringDepth = ctx.createGain();
      ringDepth.gain.value = 0.85;

      ringOsc.connect(ringDepth);
      ringDepth.connect(ringCarrier.gain);

      const presence = ctx.createBiquadFilter();
      presence.type = 'bandpass';
      presence.frequency.value = 1350;
      presence.Q.value = 0.95;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 1.25;

      // Subtle clarity tap so children's words stay hilarious & intelligible
      const dryClarity = ctx.createGain();
      dryClarity.gain.value = 0.22;

      source.connect(ringCarrier);
      ringCarrier.connect(presence);
      presence.connect(wetGain);
      wetGain.connect(outGain);

      source.connect(dryClarity);
      dryClarity.connect(outGain);

      ringOsc.start(t);
      ringOsc.stop(endTime + 0.02);
      stoppables.push(ringOsc);
      break;
    }

    case 'giantDino': {
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 280;
      lowShelf.gain.value = 6.5;

      const warmLp = ctx.createBiquadFilter();
      warmLp.type = 'lowpass';
      warmLp.frequency.value = 4400;

      source.connect(lowShelf);
      lowShelf.connect(warmLp);
      warmLp.connect(outGain);
      break;
    }
  }

  source.start(t, 0, playDuration * rate + 0.02);
  try {
    source.stop(endTime + 0.02);
  } catch {
    // Ignore if already bounded
  }

  let stopped = false;
  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        outGain.gain.cancelScheduledValues(now);
        outGain.gain.setValueAtTime(Math.max(0.0001, outGain.gain.value), now);
        outGain.gain.linearRampToValueAtTime(0, now + 0.008);
      } catch {
        // Ignore on offline or closed contexts
      }
      for (const node of stoppables) {
        try {
          node.stop(now + 0.012);
        } catch {
          // Already stopped
        }
      }
    },
  };
}

/**
 * Manages decoded Silly Parrot clip buffers (up to 6 clips, indexed by `clipId` and/or `filename`)
 * plus live preview and scheduled loop playback cleanup.
 */
export class ParrotMixer {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly aliases = new Map<string, string>(); // alias -> canonical key
  private previewHandle: ScheduledParrotPlayback | null = null;
  private readonly scheduledHandles = new Set<ScheduledParrotPlayback>();

  setClipBuffer(clipId: string, buffer: AudioBuffer, filename?: string): void {
    this.buffers.set(clipId, buffer);
    if (filename && filename !== clipId) {
      this.buffers.set(filename, buffer);
      this.aliases.set(clipId, filename);
      this.aliases.set(filename, clipId);
    }
  }

  getClipBuffer(clipIdOrFilename: string, fallbackFilename?: string): AudioBuffer | null {
    const direct = this.buffers.get(clipIdOrFilename);
    if (direct) return direct;
    if (fallbackFilename) {
      const byName = this.buffers.get(fallbackFilename);
      if (byName) return byName;
    }
    return null;
  }

  removeClipBuffer(clipId: string): void {
    const alias = this.aliases.get(clipId);
    this.buffers.delete(clipId);
    this.aliases.delete(clipId);
    if (alias) {
      this.buffers.delete(alias);
      this.aliases.delete(alias);
    }
  }

  hasClip(clipIdOrFilename: string): boolean {
    return this.buffers.has(clipIdOrFilename);
  }

  clear(): void {
    this.stopPreview();
    this.stopAllScheduled();
    this.buffers.clear();
    this.aliases.clear();
  }

  previewClip(
    ctx: BaseAudioContext,
    destination: AudioNode,
    clipIdOrFilename: string,
    fx: ParrotVoiceFX = 'normal',
    fallbackFilename?: string
  ): boolean {
    this.stopPreview();
    const buffer = this.getClipBuffer(clipIdOrFilename, fallbackFilename);
    if (!buffer) return false;
    this.previewHandle = scheduleParrotClipNode(ctx, destination, buffer, {
      fx,
      startTime: ctx.currentTime,
      isQuickClip: true,
    });
    return true;
  }

  stopPreview(): void {
    if (this.previewHandle) {
      this.previewHandle.stop();
      this.previewHandle = null;
    }
  }

  scheduleLiveClip(
    ctx: AudioContext,
    destination: AudioNode,
    clip: ParrotClipEntry,
    startTime: number,
    loopDurationSec: number
  ): void {
    const buffer = this.getClipBuffer(clip.id, clip.filename);
    if (!buffer) return;

    const barSec = loopDurationSec / LOOP_BARS;
    const maxDurationSec = clip.repeatEveryBar ? barSec : loopDurationSec;

    const handle = scheduleParrotClipNode(ctx, destination, buffer, {
      fx: clip.fx,
      startTime,
      maxDurationSec,
      isQuickClip: clip.isQuickClip,
      loopDurationSec,
    });

    this.scheduledHandles.add(handle);
    const cleanupMs = Math.max(
      100,
      Math.round((startTime - ctx.currentTime + maxDurationSec + 0.15) * 1000)
    );
    setTimeout(() => {
      this.scheduledHandles.delete(handle);
    }, cleanupMs);
  }

  stopAllScheduled(): void {
    for (const handle of this.scheduledHandles) {
      handle.stop();
    }
    this.scheduledHandles.clear();
  }
}
