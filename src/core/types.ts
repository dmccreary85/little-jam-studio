import type { IStudioAudioEngine } from './audioContract';

// MARK: - Core Studio Enums & Value Types

export type BandVibe = 'showtime' | 'cozyCraft';

export type StudioTier = 'little' | 'pro';

export type DrumResolution = 8 | 16;

export type RecordQuantizeMode = 'off' | '1/8' | '1/16';

export type SongSectionId = 'A' | 'B';

export type SongSectionPlayback = 'loopActive' | 'chainAB';

export type ScaleId =
  | 'free'
  | 'cMajor'
  | 'aMinor'
  | 'cPentatonic'
  | 'cBlues'
  | 'dDorian';

export interface MasterFxSettings {
  /** Master low-pass filter cutoff in Hz (400..18000; 18000 = wide open). */
  filterCutoffHz: number;
  /** Room reverb send level (0..0.6; default 0.14). */
  reverbMix: number;
  /** Tempo-synced stereo echo send level (0..0.5; default 0). */
  delayMix: number;
}

export interface SongSectionData {
  drumPattern: DrumPattern;
  drumPattern16?: DrumPattern;
  bassNotes: NoteEvent[];
  synthNotes: NoteEvent[];
  bassLayers: TrackLayer[];
  synthLayers: TrackLayer[];
}

export type BandMember =
  | 'dinoDrummer'
  | 'bassBear'
  | 'synthUnicorn'
  | 'sillyParrot';

export type DrumLane = 'kick' | 'snare' | 'hihat' | 'clap';

/**
 * 4-lane x 8-step drum grid. Each step is an eighth note (0.5 beat),
 * looping cleanly across the 4-bar (16-beat) studio cycle.
 */
export interface DrumPattern {
  kick: boolean[];
  snare: boolean[];
  hihat: boolean[];
  clap: boolean[];
}

export type SynthVoice =
  | 'sparkleKeytar'
  | 'funkyPiano'
  | 'spaceSynth'
  | 'kalimbaBell'
  | 'customSampler';

export interface CustomSampleMetadata {
  id: string;
  name: string;
  emoji: string;
  /** IndexedDB audio blob key for the trimmed sample (e.g. `sample-<id>.wav`). */
  filename: string;
  /** Optional untrimmed raw capture blob key so the trim editor can recover full clip audio. */
  rawFilename?: string | null;
  rootMidiNote: number;
  detectedPitchHz?: number | null;
  loopEnabled: boolean;
  durationSec: number;
  trimStartSec?: number | null;
  trimEndSec?: number | null;
}

export interface NoteEvent {
  id: string;
  /** Standard MIDI note number (0..127). */
  midiNote: number;
  /** Velocity (1..127). */
  velocity: number;
  /** Beat position within the 4-bar loop (0.0 ..< 16.0). */
  startBeat: number;
  durationBeats: number;
  instrumentVoice: SynthVoice;
  /** The `TrackLayer` this note belongs to, or null for ungrouped legacy notes. */
  layerID?: string | null;
}

/** One recording pass of Bass Bear or Synth Unicorn. */
export interface TrackLayer {
  id: string;
  name: string;
  member: BandMember;
  voice: SynthVoice;
  colorHex: string;
  isMuted: boolean;
  createdAt: string;
}

export type ParrotVoiceFX =
  | 'normal'
  | 'squeakyParrot'
  | 'sillyRobot'
  | 'giantDino';

/** One Silly Parrot vocal recording placed in the 4-bar loop. */
export interface ParrotClipEntry {
  id: string;
  name: string;
  /** IndexedDB audio blob key (e.g. `parrot-<id>.wav`). */
  filename: string;
  /** Where the clip starts in beats from bar 1 (0 ..< 16; bar 3 = 8). */
  startBeat: number;
  /** Triggers the clip in every bar at the same beat offset inside the bar. */
  repeatEveryBar: boolean;
  /** True for a free-length Quick Record clip; false for a 4-bar tempo-synced take. */
  isQuickClip: boolean;
  fx: ParrotVoiceFX;
  isMuted: boolean;
  /** Length of the recording in seconds, or 0 when unknown. */
  durationSec: number;
}

/** Settings chosen before the first Silly Parrot clip is recorded. */
export interface ParrotDraft {
  fx: ParrotVoiceFX;
  startBeat: number;
  repeatEveryBar: boolean;
  isQuickClip: boolean;
}

/** 6 Showtime gag pads + 6 Cozy Craft foley pads. */
export type SfxPadId =
  | 'dinoRoar'
  | 'boing'
  | 'laser'
  | 'airhorn'
  | 'crowdCheer'
  | 'recordScratch'
  | 'windChime'
  | 'gentleRain'
  | 'marimbaSparkle'
  | 'owlHoot'
  | 'waterSplash'
  | 'twilightCricket';

/** 7 bundled Australian TTS callouts. */
export type CalloutId =
  | 'count-in'
  | 'awesome-riff'
  | 'mega-groove'
  | 'encore-2min'
  | 'cozy-2min'
  | 'curtain-call'
  | 'your-turn-talk';

export type StarterGroove =
  | 'dinoStomp'
  | 'spaceFunk'
  | 'unicornPop'
  | 'cozyMarimba';

export interface SongProject {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  bpm: number;
  vibe: BandVibe;
  drumPattern: DrumPattern;
  bassNotes: NoteEvent[];
  synthNotes: NoteEvent[];
  synthVoice: SynthVoice;
  /** One entry per Bass Bear recording pass, oldest first. */
  bassLayers: TrackLayer[];
  /** One entry per Synth Unicorn recording pass, oldest first. */
  synthLayers: TrackLayer[];
  /** Silly Parrot's recordings, oldest first; at most 6. */
  parrotClips: ParrotClipEntry[];
  /** Selected Parrot clip ID, or null when no clips exist. */
  selectedParrotClipID: string | null;
  /** Draft settings applied to the first Parrot recording when `parrotClips` is empty. */
  parrotDraft: ParrotDraft;
  customSample: CustomSampleMetadata | null;
  mutedMembers: BandMember[];
  soloMember: BandMember | null;
  // Optional Pro Jam (Ages 7-10) extensions — all default gracefully for Little Jam songs
  drumResolution?: DrumResolution;
  drumPattern16?: DrumPattern;
  swingAmount?: number;
  memberVolumes?: Partial<Record<BandMember, number>>;
  fxSettings?: MasterFxSettings;
  metronomeEnabled?: boolean;
  recordQuantize?: RecordQuantizeMode;
  activeSection?: SongSectionId;
  sectionPlayback?: SongSectionPlayback;
  sectionA?: SongSectionData | null;
  sectionB?: SongSectionData | null;
}

/** Durable entry in the browser "My Sounds" custom sample bank. */
export interface SavedSampleRecord extends CustomSampleMetadata {
  /** IndexedDB audio blob key for the trimmed playable audio. */
  blobId: string;
  /** Optional IndexedDB audio blob key for the raw untrimmed capture. */
  rawBlobId?: string | null;
  savedAt: string;
}

// MARK: - Free Play Types

export type FreePlayInstrument =
  | 'sparkleKeytar'
  | 'funkyPiano'
  | 'spaceSynth'
  | 'kalimbaBell'
  | 'bassBear'
  | 'mySound';

export type FreePlayMode = 'single' | 'autoChord' | 'rainbowArp';

export type FreePlayKeySpan = 'oneOctave' | 'twoOctaves';

export type FreePlayGrooveMode = 'off' | 'softClick' | 'miniBeat';

export type FreePlayInputSource = 'onScreen' | 'computerKeyboard' | 'micPitch';

export interface FreePlayLayer {
  id: string;
  name: string;
  shortLabel: string;
  emoji: string;
  colorHex: string;
  member: BandMember;
  voice: SynthVoice;
  notes: NoteEvent[];
  isMuted: boolean;
}

export interface FloatingNoteSparkle {
  id: string;
  midiNote: number;
  normalizedX: number;
  symbol: string;
  colorHex: string;
  createdAt: number;
  driftX: number;
  isEcho: boolean;
}

// MARK: - Practice & Lessons Types

export type SongDifficulty = 'starter' | 'groovy' | 'superstar';

export interface PracticeSongNote {
  id: number;
  midiNote: number;
  startBeat: number;
  durationBeats: number;
  lyric: string;
  /** Suggested right-hand finger number: 1 (thumb) .. 5 (pinky). */
  finger: number;
}

export interface PracticeSong {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  difficulty: SongDifficulty;
  baseBpm: number;
  bandMate: BandMember;
  notes: PracticeSongNote[];
  totalBeats: number;
  isCustom?: boolean;
  /** True for the 8 intermediate/pro challenge classics unlocked in Pro Jam mode. */
  proPack?: boolean;
}

export type PracticeLessonId =
  | 'rainbowNotes'
  | 'highAndLow'
  | 'bouncyRhythm'
  | 'magicChords';

export interface PracticeLessonStep {
  midiNote: number;
  finger: number;
  prompt: string;
}

export interface MagicChordTarget {
  id: string;
  name: string;
  midiNotes: number[];
  accentHex: string;
}

export interface PracticeLesson {
  id: PracticeLessonId;
  number: number;
  title: string;
  shortTitle: string;
  emoji: string;
  subtitle: string;
  kind: 'sequence' | 'chords';
  showTwoBlackKeysLandmark: boolean;
  initialCoachMessage: string;
  completionMessage: string;
  completionCallout: CalloutId;
  /** Ordered note steps for sequence lessons. */
  sequence?: PracticeLessonStep[];
  /** Target chords for the Magic Chords lesson. */
  chords?: MagicChordTarget[];
  /** Optional key -> suggested finger badge map. */
  fingerBadges: Record<number, number>;
}

// MARK: - Producer Missions Types

export type ProducerMissionId =
  | 'buildFirstBeat'
  | 'lockInBassline'
  | 'layerMelody'
  | 'mixingEngineer'
  | 'sampleSillySound'
  | 'produceHitSong';

export interface ProducerMissionStep {
  id: string;
  instruction: string;
  compactInstruction: string;
  hint: string;
}

export interface ProducerMission {
  id: ProducerMissionId;
  number: number;
  emoji: string;
  title: string;
  conceptBadge: string;
  producerSummary: string;
  accentHex: string;
  startingMember: BandMember;
  completionHeadline: string;
  compactCompletionHeadline: string;
  completionCallout: CalloutId;
  steps: ProducerMissionStep[];
}

export type ProducerActionEvent =
  | {
      type: 'notePlayed';
      member: BandMember;
      midiNote: number;
      synthVoice: SynthVoice;
      hasCustomSample: boolean;
    }
  | {
      type: 'muteToggled';
      member: BandMember;
      isNowMuted: boolean;
    }
  | {
      type: 'bpmChanged';
      from: number;
      to: number;
    }
  | {
      type: 'vibeSwitched';
      from: BandVibe;
      to: BandVibe;
    }
  | {
      type: 'parrotFxChanged';
      fx: ParrotVoiceFX;
    }
  | {
      type: 'starterLoaded';
      groove: StarterGroove;
    }
  | {
      type: 'songSaved';
    }
  | {
      type: 'stateChanged';
    };

export interface ProducerMissionState {
  activeMissionId: ProducerMissionId | null;
  currentStepIndex: number;
  completedStepCount: number;
  isMissionComplete: boolean;
  completedMissionIds: ProducerMissionId[];
  confettiBurstCount: number;
  distinctSampledNotesPlayed: number[];
  // Per-run latched flags (reset whenever a mission starts or is dismissed)
  hasSelectedBassBear: boolean;
  hasSelectedSynthUnicorn: boolean;
  hasPlayedWithInstrument: boolean;
  hasMutedBreakdown: boolean;
  hasUnmutedDrop: boolean;
  hasChangedBpm: boolean;
  hasChangedParrotFX: boolean;
  vibesSeenInMission: BandVibe[];
  hasSavedSongInMission: boolean;
}

export interface ProducerEvaluationContext {
  project: SongProject;
  selectedMember: BandMember;
  isPlaying: boolean;
}

// MARK: - Recording Outcome & App Navigation

export type RecordingOutcome =
  | { kind: 'drumPattern'; pattern: DrumPattern; recordedNoteCount?: number }
  | { kind: 'melodicNotes'; notes: NoteEvent[]; recordedNoteCount?: number }
  | {
      kind: 'parrotAudio';
      clipId: string;
      filename: string;
      audioBlob: Blob;
      durationSec: number;
      isQuickClip: boolean;
    };

export type AppTab = 'studio' | 'freePlay' | 'practice';

export type AudioEngineHandle = IStudioAudioEngine;
