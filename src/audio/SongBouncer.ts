import type { BounceWavOptions } from '../core/audioContract';
import {
  ALL_DRUM_LANES,
  DRUM_STEP_COUNT,
  LOOP_BARS,
  TOTAL_LOOP_BEATS,
  audibleBassNotes,
  audibleSynthNotes,
  clampBpm,
  isMemberAudible,
  wrappedBeat,
} from '../core/models';
import type { DrumLane, ParrotClipEntry, SongProject } from '../core/types';
import { getParrotTriggerBeats, scheduleParrotClipNode } from './ParrotMixer';
import { decodeWavOrAudio, encodeWav } from './SampleProcessor';
import {
  bassPatchForVibe,
  buildCustomSampleSlot,
  createMasterBus,
  melodicPatchForSynthVoice,
  scheduleMelodicNote,
  triggerDrum,
  type CustomSampleSlot,
} from './SynthEngine';

export const DEFAULT_BOUNCE_LOOPS = 2;
export const DEFAULT_BOUNCE_SAMPLE_RATE = 44100;
export const BOUNCE_TAIL_SECONDS = 1.5;
const STEPS_PER_LOOP = 32; // 4 bars x 8 eighth-note steps

/** Musical velocity accents for the 8-step drum grid matching `LoopSequence.swift`. */
export function drumGrooveVelocity(lane: DrumLane, gridStep: number): number {
  switch (lane) {
    case 'kick':
      return gridStep === 0 ? 118 : 108;
    case 'snare':
      return 110;
    case 'hihat':
      return gridStep % 2 === 0 ? 98 : 76;
    case 'clap':
      return 102;
  }
}

export interface BounceRuntimeSources {
  getLoadedCustomSample?: () => CustomSampleSlot | null;
  getLoadedParrotBuffer?: (clip: ParrotClipEntry) => AudioBuffer | null;
}

/** Clones an `AudioBuffer` created on another context so `OfflineAudioContext` can play it safely. */
function cloneAudioBufferForContext(
  ctx: BaseAudioContext,
  source: AudioBuffer
): AudioBuffer {
  const clone = ctx.createBuffer(
    source.numberOfChannels,
    source.length,
    source.sampleRate
  );
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    clone.copyToChannel(new Float32Array(source.getChannelData(ch)), ch);
  }
  return clone;
}

/**
 * Renders a `SongProject` offline via `OfflineAudioContext` (default: 2 full 4-bar loops =
 * 8 bars / 32 beats + 1.5 s ring-out tail) into a stereo 16-bit PCM RIFF WAV `Blob`.
 *
 * Includes all audible drums, audible bass layers, audible synth layers (preserving each note's
 * `instrumentVoice` including `customSampler`), and all audible Silly Parrot clips with per-clip FX.
 */
export async function bounceSongToWav(
  project: SongProject,
  options: BounceWavOptions = {},
  sources: BounceRuntimeSources = {}
): Promise<Blob> {
  const loops = Math.max(1, Math.round(options.loops ?? DEFAULT_BOUNCE_LOOPS));
  const sampleRate = Math.max(
    8000,
    Math.round(options.sampleRate ?? DEFAULT_BOUNCE_SAMPLE_RATE)
  );
  const bpm = clampBpm(project.bpm);
  const beatSec = 60 / bpm;
  const loopSec = TOTAL_LOOP_BEATS * beatSec;
  const barSec = loopSec / LOOP_BARS;
  const totalSec = loops * loopSec + BOUNCE_TAIL_SECONDS;
  const totalFrames = Math.max(1, Math.ceil(totalSec * sampleRate));

  const OfflineCtxCtor =
    typeof globalThis !== 'undefined'
      ? (
          globalThis as unknown as {
            OfflineAudioContext?: typeof OfflineAudioContext;
            webkitOfflineAudioContext?: typeof OfflineAudioContext;
          }
        ).OfflineAudioContext ??
        (
          globalThis as unknown as {
            webkitOfflineAudioContext?: typeof OfflineAudioContext;
          }
        ).webkitOfflineAudioContext
      : undefined;

  if (!OfflineCtxCtor) {
    // Graceful fallback in headless/jsdom environments where OfflineAudioContext is absent
    const silentL = new Float32Array(totalFrames);
    const silentR = new Float32Array(totalFrames);
    return encodeWav([silentL, silentR], sampleRate);
  }

  const offlineCtx = new OfflineCtxCtor(2, totalFrames, sampleRate);
  const bus = createMasterBus(offlineCtx, offlineCtx.destination, false);

  // 1. Resolve custom sampler buffer for offline context if needed
  let offlineCustomSample: CustomSampleSlot | null = null;
  if (options.customSampleBlob) {
    try {
      const decoded = await decodeWavOrAudio(offlineCtx, options.customSampleBlob);
      offlineCustomSample = buildCustomSampleSlot(
        offlineCtx,
        decoded,
        project.customSample?.rootMidiNote ?? 60,
        project.customSample?.loopEnabled ?? false
      );
    } catch {
      offlineCustomSample = null;
    }
  } else {
    const liveSlot = sources.getLoadedCustomSample?.();
    if (liveSlot) {
      const cloned = cloneAudioBufferForContext(offlineCtx, liveSlot.buffer);
      offlineCustomSample = buildCustomSampleSlot(
        offlineCtx,
        cloned,
        project.customSample?.rootMidiNote ?? liveSlot.rootMidiNote,
        project.customSample?.loopEnabled ?? liveSlot.loopEnabled
      );
    }
  }

  // 2. Resolve audible Silly Parrot clip buffers for offline context
  const audibleParrotClips = isMemberAudible(project, 'sillyParrot')
    ? project.parrotClips.filter((clip) => !clip.isMuted)
    : [];
  const parrotBuffers = new Map<string, AudioBuffer>();

  for (const clip of audibleParrotClips) {
    const blob =
      options.parrotAudioBlobs?.[clip.filename] ??
      options.parrotAudioBlobs?.[clip.id];
    if (blob) {
      try {
        const decoded = await decodeWavOrAudio(offlineCtx, blob);
        parrotBuffers.set(clip.id, decoded);
        continue;
      } catch {
        // Fall through to live engine cache
      }
    }
    const loaded = sources.getLoadedParrotBuffer?.(clip);
    if (loaded) {
      parrotBuffers.set(clip.id, cloneAudioBufferForContext(offlineCtx, loaded));
    }
  }

  // 3. Schedule every loop pass onto the OfflineAudioContext timeline
  const drumsAudible = isMemberAudible(project, 'dinoDrummer');
  const bassAudible = isMemberAudible(project, 'bassBear');
  const synthAudible = isMemberAudible(project, 'synthUnicorn');

  const bassPatch = bassPatchForVibe(project.vibe);
  const bassNotes = bassAudible ? audibleBassNotes(project) : [];
  const synthNotes = synthAudible ? audibleSynthNotes(project) : [];

  for (let loopIndex = 0; loopIndex < loops; loopIndex++) {
    const loopStartSec = loopIndex * loopSec;

    // Drums: 32 eighth-note steps per 4-bar loop
    if (drumsAudible) {
      for (let step = 0; step < STEPS_PER_LOOP; step++) {
        const gridStep = step % DRUM_STEP_COUNT;
        const stepTime = loopStartSec + step * 0.5 * beatSec;
        for (const lane of ALL_DRUM_LANES) {
          if (project.drumPattern[lane][gridStep]) {
            triggerDrum(
              offlineCtx,
              bus.input,
              lane,
              project.vibe,
              stepTime,
              drumGrooveVelocity(lane, gridStep)
            );
          }
        }
      }
    }

    // Bass Bear notes
    for (const note of bassNotes) {
      if (note.velocity <= 0) continue;
      const startSec = loopStartSec + wrappedBeat(note.startBeat) * beatSec;
      const durSec = Math.max(0.0625, note.durationBeats) * beatSec;
      scheduleMelodicNote(offlineCtx, bus.input, {
        patch: bassPatch,
        midiNote: note.midiNote,
        velocity: note.velocity,
        startTime: startSec,
        durationSec: durSec,
        reverbSend: bus.reverbSend,
      });
    }

    // Synth Unicorn notes (preserving each note's own instrumentVoice, including customSampler!)
    for (const note of synthNotes) {
      if (note.velocity <= 0) continue;
      const startSec = loopStartSec + wrappedBeat(note.startBeat) * beatSec;
      const durSec = Math.max(0.0625, note.durationBeats) * beatSec;
      const patch = melodicPatchForSynthVoice(note.instrumentVoice);
      scheduleMelodicNote(offlineCtx, bus.input, {
        patch,
        midiNote: note.midiNote,
        velocity: note.velocity,
        startTime: startSec,
        durationSec: durSec,
        customSample: patch === 'customSampler' ? offlineCustomSample : null,
        reverbSend: bus.reverbSend,
      });
    }

    // Silly Parrot multi-clip arrangement with per-clip FX
    for (const clip of audibleParrotClips) {
      const buffer = parrotBuffers.get(clip.id);
      if (!buffer) continue;
      const triggers = getParrotTriggerBeats(clip);
      const maxDurationSec = clip.repeatEveryBar ? barSec : loopSec;
      for (const triggerBeat of triggers) {
        scheduleParrotClipNode(offlineCtx, bus.input, buffer, {
          fx: clip.fx,
          startTime: loopStartSec + triggerBeat * beatSec,
          maxDurationSec,
          isQuickClip: clip.isQuickClip,
          loopDurationSec: loopSec,
        });
      }
    }
  }

  // 4. Render offline & encode to 16-bit stereo RIFF WAV
  const rendered = await offlineCtx.startRendering();
  const left = rendered.getChannelData(0);
  const right =
    rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  return encodeWav([left, right], rendered.sampleRate || sampleRate);
}
