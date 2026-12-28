import type { BounceWavOptions } from '../core/audioContract';
import {
  ALL_BAND_MEMBERS,
  ALL_DRUM_LANES,
  DRUM_STEP_COUNT,
  DRUM_STEP_COUNT_16,
  LOOP_BARS,
  TOTAL_LOOP_BEATS,
  audibleNotesInSection,
  clampBpm,
  expandDrum8To16,
  getDrumResolution,
  getMasterFxSettings,
  getMemberVolume,
  getSectionData,
  getSwingAmount,
  hasSectionBContent,
  isMemberAudible,
  wrappedBeat,
} from '../core/models';
import type {
  DrumLane,
  ParrotClipEntry,
  SongProject,
  SongSectionId,
} from '../core/types';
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

  // Apply per-member mixer volumes and master FX cleanly to offline bounce
  for (const member of ALL_BAND_MEMBERS) {
    bus.memberBuses[member].gain.value = getMemberVolume(project, member);
  }
  const fx = getMasterFxSettings(project);
  if (bus.masterFilter) {
    bus.masterFilter.frequency.value = fx.filterCutoffHz;
  }
  bus.reverbSend.gain.value = fx.reverbMix * 0.45;
  bus.masterReverbTap.gain.value = 1.0;
  if (bus.delayNode && bus.delayWet) {
    bus.delayNode.delayTime.value = Math.min(1.2, Math.max(0.12, (60 / bpm) * 0.75));
    bus.delayWet.gain.value = fx.delayMix;
  }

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
  const drumRes = getDrumResolution(project);
  const swing = getSwingAmount(project);
  const useChainAB =
    project.sectionPlayback === 'chainAB' && hasSectionBContent(project);
  const defaultSectionId: SongSectionId =
    project.activeSection === 'B' ? 'B' : 'A';

  for (let loopIndex = 0; loopIndex < loops; loopIndex++) {
    const loopStartSec = loopIndex * loopSec;
    const sectionId: SongSectionId = useChainAB
      ? loopIndex % 2 === 0
        ? 'A'
        : 'B'
      : defaultSectionId;
    const sectionData = getSectionData(project, sectionId);
    const bassNotes = bassAudible
      ? audibleNotesInSection(sectionData, 'bassBear')
      : [];
    const synthNotes = synthAudible
      ? audibleNotesInSection(sectionData, 'synthUnicorn')
      : [];

    // Drums: 8-step (32/loop) or 16-step (64/loop) with Groove Swing
    if (drumsAudible) {
      const stepsPerBar = drumRes === 16 ? DRUM_STEP_COUNT_16 : DRUM_STEP_COUNT;
      const stepBeats = drumRes === 16 ? 0.25 : 0.5;
      const totalSteps = stepsPerBar * 4;
      const pattern =
        drumRes === 16
          ? (sectionData.drumPattern16 ?? expandDrum8To16(sectionData.drumPattern))
          : sectionData.drumPattern;
      for (let step = 0; step < totalSteps; step++) {
        const gridStep = step % stepsPerBar;
        const swingOffsetSec =
          swing > 0 && gridStep % 2 === 1 ? swing * stepBeats * beatSec * 0.55 : 0;
        const stepTime = loopStartSec + step * stepBeats * beatSec + swingOffsetSec;
        const velocityIndex = drumRes === 16 ? Math.floor(gridStep / 2) : gridStep;
        const ghostScale = drumRes === 16 && gridStep % 2 === 1 ? 0.84 : 1.0;
        for (const lane of ALL_DRUM_LANES) {
          if (pattern[lane][gridStep]) {
            triggerDrum(
              offlineCtx,
              bus.memberBuses.dinoDrummer,
              lane,
              project.vibe,
              stepTime,
              Math.round(drumGrooveVelocity(lane, velocityIndex) * ghostScale)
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
      scheduleMelodicNote(offlineCtx, bus.memberBuses.bassBear, {
        patch: bassPatch,
        midiNote: note.midiNote,
        velocity: note.velocity,
        startTime: startSec,
        durationSec: durSec,
        reverbSend: null,
      });
    }

    // Synth Unicorn notes (preserving each note's own instrumentVoice, including customSampler!)
    for (const note of synthNotes) {
      if (note.velocity <= 0) continue;
      const startSec = loopStartSec + wrappedBeat(note.startBeat) * beatSec;
      const durSec = Math.max(0.0625, note.durationBeats) * beatSec;
      const patch = melodicPatchForSynthVoice(note.instrumentVoice);
      scheduleMelodicNote(offlineCtx, bus.memberBuses.synthUnicorn, {
        patch,
        midiNote: note.midiNote,
        velocity: note.velocity,
        startTime: startSec,
        durationSec: durSec,
        customSample: patch === 'customSampler' ? offlineCustomSample : null,
        reverbSend: null,
      });
    }

    // Silly Parrot multi-clip arrangement with per-clip FX
    for (const clip of audibleParrotClips) {
      const buffer = parrotBuffers.get(clip.id);
      if (!buffer) continue;
      const triggers = getParrotTriggerBeats(clip);
      const maxDurationSec = clip.repeatEveryBar ? barSec : loopSec;
      for (const triggerBeat of triggers) {
        scheduleParrotClipNode(offlineCtx, bus.memberBuses.sillyParrot, buffer, {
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
