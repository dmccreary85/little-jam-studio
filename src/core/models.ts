import type {
  BandMember,
  BandVibe,
  CalloutId,
  CustomSampleMetadata,
  DrumLane,
  DrumPattern,
  DrumResolution,
  FreePlayGrooveMode,
  FreePlayInstrument,
  FreePlayKeySpan,
  FreePlayMode,
  MasterFxSettings,
  NoteEvent,
  ParrotClipEntry,
  ParrotDraft,
  ParrotVoiceFX,
  ScaleId,
  SfxPadId,
  SongProject,
  SongSectionData,
  SongSectionId,
  StarterGroove,
  SynthVoice,
  TrackLayer,
} from './types';

// MARK: - Studio Constants

export const LOOP_BARS = 4;
export const BEATS_PER_BAR = 4;
export const TOTAL_LOOP_BEATS = 16;
export const BPM_MIN = 60;
export const BPM_MAX = 160;
export const DRUM_STEP_COUNT = 8;
export const DRUM_STEP_COUNT_16 = 16;
export const MAX_PARROT_CLIPS = 6;
/** Downbeats first, then the middle of each bar. */
export const PARROT_START_CHOICES: readonly number[] = [
  0, 4, 8, 12, 2, 6, 10, 14,
];

/** Six cheerful layer colours that stay easy to tell apart next to each other. */
export const TRACK_LAYER_PALETTE: readonly string[] = [
  '#F59E0B',
  '#38BDF8',
  '#FB7185',
  '#34D399',
  '#C084FC',
  '#FACC15',
];

export const ALL_BAND_MEMBERS: readonly BandMember[] = [
  'dinoDrummer',
  'bassBear',
  'synthUnicorn',
  'sillyParrot',
];

export const ALL_DRUM_LANES: readonly DrumLane[] = [
  'kick',
  'snare',
  'hihat',
  'clap',
];

export const ALL_SYNTH_VOICES: readonly SynthVoice[] = [
  'sparkleKeytar',
  'funkyPiano',
  'spaceSynth',
  'kalimbaBell',
  'customSampler',
];

export const ALL_PARROT_VOICE_FX: readonly ParrotVoiceFX[] = [
  'normal',
  'squeakyParrot',
  'sillyRobot',
  'giantDino',
];

// MARK: - ID & Beat Utilities

export function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  const bytes = Array.from({ length: 16 }, () =>
    Math.floor(Math.random() * 256)
  );
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Folds any finite beat position cleanly into the 4-bar loop `[0, 16)`. */
export function wrappedBeat(beat: number): number {
  if (!Number.isFinite(beat)) return 0;
  const rest = beat % TOTAL_LOOP_BEATS;
  const wrapped = rest < 0 ? rest + TOTAL_LOOP_BEATS : rest;
  return wrapped < TOTAL_LOOP_BEATS ? wrapped : 0;
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 110;
  return Math.min(Math.max(bpm, BPM_MIN), BPM_MAX);
}

// MARK: - Metadata Catalogs

export interface BandVibeMetaInfo {
  id: BandVibe;
  displayName: string;
  subtitle: string;
  defaultBpm: number;
  twoMinuteWarningCallout: CalloutId;
  primaryAccentHex: string;
}

export const BandVibeMeta: Record<BandVibe, BandVibeMetaInfo> = {
  showtime: {
    id: 'showtime',
    displayName: 'Showtime',
    subtitle: 'Big lights & silly stage energy',
    defaultBpm: 110,
    twoMinuteWarningCallout: 'encore-2min',
    primaryAccentHex: '#FF6B6B',
  },
  cozyCraft: {
    id: 'cozyCraft',
    displayName: 'Cozy Craft',
    subtitle: 'Warm wood, soft chimes & calm grooves',
    defaultBpm: 88,
    twoMinuteWarningCallout: 'cozy-2min',
    primaryAccentHex: '#E09F5A',
  },
};

export interface BandMemberMetaInfo {
  id: BandMember;
  displayName: string;
  shortName: string;
  instrumentRole: string;
  accentColorHex: string;
  emoji: string;
  spriteName: string;
  spriteFilename: string;
  spriteUrl: string;
}

export const STAGE_CURTAIN_URL = '/assets/sprites/stage-curtain-frame.webp';

export const BandMemberMeta: Record<BandMember, BandMemberMetaInfo> = {
  dinoDrummer: {
    id: 'dinoDrummer',
    displayName: 'Dino Drummer',
    shortName: 'Drums',
    instrumentRole: '8-Step Beat Kit',
    accentColorHex: '#34D399',
    emoji: '🦖',
    spriteName: 'dino-drummer',
    spriteFilename: 'dino-drummer.webp',
    spriteUrl: '/assets/sprites/dino-drummer.webp',
  },
  bassBear: {
    id: 'bassBear',
    displayName: 'Bass Bear',
    shortName: 'Bass',
    instrumentRole: 'Funky Bass',
    accentColorHex: '#F59E0B',
    emoji: '🐻',
    spriteName: 'bass-bear',
    spriteFilename: 'bass-bear.webp',
    spriteUrl: '/assets/sprites/bass-bear.webp',
  },
  synthUnicorn: {
    id: 'synthUnicorn',
    displayName: 'Synth Unicorn',
    shortName: 'Synth',
    instrumentRole: 'Keytar & Keys',
    accentColorHex: '#C084FC',
    emoji: '🦄',
    spriteName: 'synth-unicorn',
    spriteFilename: 'synth-unicorn.webp',
    spriteUrl: '/assets/sprites/synth-unicorn.webp',
  },
  sillyParrot: {
    id: 'sillyParrot',
    displayName: 'Silly Parrot',
    shortName: 'Parrot',
    instrumentRole: 'Voice & Funny FX',
    accentColorHex: '#38BDF8',
    emoji: '🦜',
    spriteName: 'silly-parrot',
    spriteFilename: 'silly-parrot.webp',
    spriteUrl: '/assets/sprites/silly-parrot.webp',
  },
};

export interface DrumLaneMetaInfo {
  id: DrumLane;
  displayName: string;
  shortLabel: string;
  midiNote: number;
  accentColorHex: string;
}

export const DrumLaneMeta: Record<DrumLane, DrumLaneMetaInfo> = {
  kick: {
    id: 'kick',
    displayName: 'Kick',
    shortLabel: 'KICK',
    midiNote: 36,
    accentColorHex: '#FB7185',
  },
  snare: {
    id: 'snare',
    displayName: 'Snare',
    shortLabel: 'SNARE',
    midiNote: 38,
    accentColorHex: '#FBBF24',
  },
  hihat: {
    id: 'hihat',
    displayName: 'Hi-Hat',
    shortLabel: 'HAT',
    midiNote: 42,
    accentColorHex: '#38BDF8',
  },
  clap: {
    id: 'clap',
    displayName: 'Clap',
    shortLabel: 'CLAP',
    midiNote: 39,
    accentColorHex: '#34D399',
  },
};

export interface SynthVoiceMetaInfo {
  id: SynthVoice;
  displayName: string;
  emoji: string;
}

export const SynthVoiceMeta: Record<SynthVoice, SynthVoiceMetaInfo> = {
  sparkleKeytar: {
    id: 'sparkleKeytar',
    displayName: 'Sparkle Keytar',
    emoji: '✨',
  },
  funkyPiano: {
    id: 'funkyPiano',
    displayName: 'Funky Piano',
    emoji: '🎹',
  },
  spaceSynth: {
    id: 'spaceSynth',
    displayName: 'Space Synth',
    emoji: '🚀',
  },
  kalimbaBell: {
    id: 'kalimbaBell',
    displayName: 'Kalimba Bell',
    emoji: '🔔',
  },
  customSampler: {
    id: 'customSampler',
    displayName: 'My Sound',
    emoji: '🎙️',
  },
};

export interface ParrotVoiceFXMetaInfo {
  id: ParrotVoiceFX;
  displayName: string;
  pitchShiftCents: number;
  emoji: string;
}

export const ParrotVoiceFXMeta: Record<ParrotVoiceFX, ParrotVoiceFXMetaInfo> = {
  normal: {
    id: 'normal',
    displayName: 'Normal',
    pitchShiftCents: 0,
    emoji: '🦜',
  },
  squeakyParrot: {
    id: 'squeakyParrot',
    displayName: 'Squeaky Parrot',
    pitchShiftCents: 700,
    emoji: '🐿️',
  },
  sillyRobot: {
    id: 'sillyRobot',
    displayName: 'Silly Robot',
    pitchShiftCents: -150,
    emoji: '🤖',
  },
  giantDino: {
    id: 'giantDino',
    displayName: 'Giant Dino',
    pitchShiftCents: -600,
    emoji: '🦖',
  },
};

export interface SfxPadMetaInfo {
  id: SfxPadId;
  vibe: BandVibe;
  displayName: string;
  resourceName: string;
  filename: string;
  url: string;
  emoji: string;
  accentColorHex: string;
}

export const SfxPadMeta: Record<SfxPadId, SfxPadMetaInfo> = {
  // Showtime gag pads (6)
  dinoRoar: {
    id: 'dinoRoar',
    vibe: 'showtime',
    displayName: 'Dino Roar',
    resourceName: 'dino-roar',
    filename: 'dino-roar.mp3',
    url: '/assets/sfx/dino-roar.mp3',
    emoji: '🦖',
    accentColorHex: '#34D399',
  },
  boing: {
    id: 'boing',
    vibe: 'showtime',
    displayName: 'Boing!',
    resourceName: 'boing',
    filename: 'boing.mp3',
    url: '/assets/sfx/boing.mp3',
    emoji: '🌀',
    accentColorHex: '#F59E0B',
  },
  laser: {
    id: 'laser',
    vibe: 'showtime',
    displayName: 'Space Laser',
    resourceName: 'laser',
    filename: 'laser.mp3',
    url: '/assets/sfx/laser.mp3',
    emoji: '⚡',
    accentColorHex: '#38BDF8',
  },
  airhorn: {
    id: 'airhorn',
    vibe: 'showtime',
    displayName: 'Airhorn',
    resourceName: 'airhorn',
    filename: 'airhorn.mp3',
    url: '/assets/sfx/airhorn.mp3',
    emoji: '📯',
    accentColorHex: '#FB7185',
  },
  crowdCheer: {
    id: 'crowdCheer',
    vibe: 'showtime',
    displayName: 'Crowd Cheer',
    resourceName: 'crowd-cheer',
    filename: 'crowd-cheer.mp3',
    url: '/assets/sfx/crowd-cheer.mp3',
    emoji: '🎉',
    accentColorHex: '#FBBF24',
  },
  recordScratch: {
    id: 'recordScratch',
    vibe: 'showtime',
    displayName: 'Scratch!',
    resourceName: 'record-scratch',
    filename: 'record-scratch.mp3',
    url: '/assets/sfx/record-scratch.mp3',
    emoji: '💿',
    accentColorHex: '#C084FC',
  },
  // Cozy Craft foley pads (6)
  windChime: {
    id: 'windChime',
    vibe: 'cozyCraft',
    displayName: 'Wind Chime',
    resourceName: 'wind-chime',
    filename: 'wind-chime.mp3',
    url: '/assets/sfx/wind-chime.mp3',
    emoji: '🎐',
    accentColorHex: '#7DD3FC',
  },
  gentleRain: {
    id: 'gentleRain',
    vibe: 'cozyCraft',
    displayName: 'Gentle Rain',
    resourceName: 'gentle-rain',
    filename: 'gentle-rain.mp3',
    url: '/assets/sfx/gentle-rain.mp3',
    emoji: '🌧️',
    accentColorHex: '#60A5FA',
  },
  marimbaSparkle: {
    id: 'marimbaSparkle',
    vibe: 'cozyCraft',
    displayName: 'Marimba',
    resourceName: 'marimba-sparkle',
    filename: 'marimba-sparkle.mp3',
    url: '/assets/sfx/marimba-sparkle.mp3',
    emoji: '✨',
    accentColorHex: '#FCD34D',
  },
  owlHoot: {
    id: 'owlHoot',
    vibe: 'cozyCraft',
    displayName: 'Owl Hoot',
    resourceName: 'owl-hoot',
    filename: 'owl-hoot.mp3',
    url: '/assets/sfx/owl-hoot.mp3',
    emoji: '🦉',
    accentColorHex: '#A78BFA',
  },
  waterSplash: {
    id: 'waterSplash',
    vibe: 'cozyCraft',
    displayName: 'Splash',
    resourceName: 'water-splash',
    filename: 'water-splash.mp3',
    url: '/assets/sfx/water-splash.mp3',
    emoji: '💧',
    accentColorHex: '#2DD4BF',
  },
  twilightCricket: {
    id: 'twilightCricket',
    vibe: 'cozyCraft',
    displayName: 'Crickets',
    resourceName: 'twilight-cricket',
    filename: 'twilight-cricket.mp3',
    url: '/assets/sfx/twilight-cricket.mp3',
    emoji: '🌙',
    accentColorHex: '#86EFAC',
  },
};

export const ALL_SFX_PADS: readonly SfxPadMetaInfo[] = Object.values(SfxPadMeta);

export function getSfxPadsForVibe(vibe: BandVibe): SfxPadMetaInfo[] {
  return ALL_SFX_PADS.filter((pad) => pad.vibe === vibe);
}

export interface CalloutMetaInfo {
  id: CalloutId;
  resourceName: string;
  filename: string;
  url: string;
}

export const CalloutMeta: Record<CalloutId, CalloutMetaInfo> = {
  'count-in': {
    id: 'count-in',
    resourceName: 'count-in',
    filename: 'count-in.mp3',
    url: '/assets/callouts/count-in.mp3',
  },
  'awesome-riff': {
    id: 'awesome-riff',
    resourceName: 'awesome-riff',
    filename: 'awesome-riff.mp3',
    url: '/assets/callouts/awesome-riff.mp3',
  },
  'mega-groove': {
    id: 'mega-groove',
    resourceName: 'mega-groove',
    filename: 'mega-groove.mp3',
    url: '/assets/callouts/mega-groove.mp3',
  },
  'encore-2min': {
    id: 'encore-2min',
    resourceName: 'encore-2min',
    filename: 'encore-2min.mp3',
    url: '/assets/callouts/encore-2min.mp3',
  },
  'cozy-2min': {
    id: 'cozy-2min',
    resourceName: 'cozy-2min',
    filename: 'cozy-2min.mp3',
    url: '/assets/callouts/cozy-2min.mp3',
  },
  'curtain-call': {
    id: 'curtain-call',
    resourceName: 'curtain-call',
    filename: 'curtain-call.mp3',
    url: '/assets/callouts/curtain-call.mp3',
  },
  'your-turn-talk': {
    id: 'your-turn-talk',
    resourceName: 'your-turn-talk',
    filename: 'your-turn-talk.mp3',
    url: '/assets/callouts/your-turn-talk.mp3',
  },
};

// MARK: - Free Play Metadata

export interface FreePlayInstrumentMetaInfo {
  id: FreePlayInstrument;
  displayName: string;
  shortName: string;
  emoji: string;
  member: BandMember;
  synthVoice: SynthVoice;
  onScreenAudioSemitoneOffset: number;
  accentColorHex: string;
}

export const FreePlayInstrumentMeta: Record<
  FreePlayInstrument,
  FreePlayInstrumentMetaInfo
> = {
  sparkleKeytar: {
    id: 'sparkleKeytar',
    displayName: 'Sparkle Keytar',
    shortName: 'Keytar',
    emoji: '✨',
    member: 'synthUnicorn',
    synthVoice: 'sparkleKeytar',
    onScreenAudioSemitoneOffset: 0,
    accentColorHex: '#A855F7',
  },
  funkyPiano: {
    id: 'funkyPiano',
    displayName: 'Funky Piano',
    shortName: 'Piano',
    emoji: '🎹',
    member: 'synthUnicorn',
    synthVoice: 'funkyPiano',
    onScreenAudioSemitoneOffset: 0,
    accentColorHex: '#FF5E7E',
  },
  spaceSynth: {
    id: 'spaceSynth',
    displayName: 'Space Synth',
    shortName: 'Space',
    emoji: '🚀',
    member: 'synthUnicorn',
    synthVoice: 'spaceSynth',
    onScreenAudioSemitoneOffset: 0,
    accentColorHex: '#0EA5E9',
  },
  kalimbaBell: {
    id: 'kalimbaBell',
    displayName: 'Kalimba Bell',
    shortName: 'Kalimba',
    emoji: '🔔',
    member: 'synthUnicorn',
    synthVoice: 'kalimbaBell',
    onScreenAudioSemitoneOffset: 0,
    accentColorHex: '#10B981',
  },
  bassBear: {
    id: 'bassBear',
    displayName: 'Bass Bear',
    shortName: 'Bass',
    emoji: '🐻',
    member: 'bassBear',
    synthVoice: 'funkyPiano',
    onScreenAudioSemitoneOffset: -12,
    accentColorHex: '#F59E0B',
  },
  mySound: {
    id: 'mySound',
    displayName: 'My Sound',
    shortName: 'My Sound',
    emoji: '🎙️',
    member: 'synthUnicorn',
    synthVoice: 'customSampler',
    onScreenAudioSemitoneOffset: 0,
    accentColorHex: '#F43F5E',
  },
};

export const FreePlayModeMeta: Record<
  FreePlayMode,
  { id: FreePlayMode; displayName: string; compactName: string; emoji: string }
> = {
  single: { id: 'single', displayName: 'Single', compactName: 'Single', emoji: '🎵' },
  autoChord: { id: 'autoChord', displayName: 'Auto-Chord', compactName: 'Chord', emoji: '🌈' },
  rainbowArp: { id: 'rainbowArp', displayName: 'Rainbow Arp', compactName: 'Arp', emoji: '✨' },
};

export const FreePlayKeySpanMeta: Record<
  FreePlayKeySpan,
  {
    id: FreePlayKeySpan;
    displayName: string;
    compactName: string;
    whiteKeyCount: number;
    semitoneSpan: number;
  }
> = {
  oneOctave: {
    id: 'oneOctave',
    displayName: '1 Oct · Big Keys',
    compactName: '1 Oct',
    whiteKeyCount: 8,
    semitoneSpan: 12,
  },
  twoOctaves: {
    id: 'twoOctaves',
    displayName: '2 Oct · 15 Keys',
    compactName: '2 Oct',
    whiteKeyCount: 15,
    semitoneSpan: 24,
  },
};

export const FreePlayGrooveModeMeta: Record<
  FreePlayGrooveMode,
  { id: FreePlayGrooveMode; displayName: string; compactName: string; emoji: string }
> = {
  off: { id: 'off', displayName: 'Off', compactName: 'Off', emoji: '🔇' },
  softClick: { id: 'softClick', displayName: 'Soft Click', compactName: 'Click', emoji: '⏱️' },
  miniBeat: { id: 'miniBeat', displayName: 'Mini Beat', compactName: 'Beat', emoji: '🥁' },
};

// MARK: - 1-Tap Magic Chords

export type MagicChordId =
  | 'cHappy'
  | 'dmWarm'
  | 'emCool'
  | 'fBright'
  | 'gRock'
  | 'amDreamy';

export interface MagicChordPreset {
  id: MagicChordId;
  title: string;
  shortSymbol: string;
  emoji: string;
  midiNotes: number[];
  colorHex: string;
}

export const MagicChord: readonly MagicChordPreset[] = [
  {
    id: 'cHappy',
    title: 'C Happy',
    shortSymbol: 'C',
    emoji: '☀️',
    midiNotes: [60, 64, 67], // C4, E4, G4
    colorHex: '#FF595E',
  },
  {
    id: 'fBright',
    title: 'F Bright',
    shortSymbol: 'F',
    emoji: '🌈',
    midiNotes: [65, 69, 72], // F4, A4, C5
    colorHex: '#52B788',
  },
  {
    id: 'gRock',
    title: 'G Rock',
    shortSymbol: 'G',
    emoji: '🎸',
    midiNotes: [67, 71, 74], // G4, B4, D5
    colorHex: '#2196F3',
  },
  {
    id: 'amDreamy',
    title: 'Am Dreamy',
    shortSymbol: 'Am',
    emoji: '🌙',
    midiNotes: [69, 72, 76], // A4, C5, E5
    colorHex: '#9B5DE5',
  },
];

// MARK: - DrumPattern Helpers

function normalizeDrumRow(raw?: boolean[]): boolean[] {
  const row = Array.from({ length: DRUM_STEP_COUNT }, () => false);
  if (!raw) return row;
  for (let i = 0; i < Math.min(raw.length, DRUM_STEP_COUNT); i++) {
    row[i] = Boolean(raw[i]);
  }
  return row;
}

export function createEmptyDrumPattern(): DrumPattern {
  return {
    kick: Array.from({ length: DRUM_STEP_COUNT }, () => false),
    snare: Array.from({ length: DRUM_STEP_COUNT }, () => false),
    hihat: Array.from({ length: DRUM_STEP_COUNT }, () => false),
    clap: Array.from({ length: DRUM_STEP_COUNT }, () => false),
  };
}

export function createDrumPattern(
  stepsByLane: Partial<Record<DrumLane, number[]>>
): DrumPattern {
  const pattern = createEmptyDrumPattern();
  for (const lane of ALL_DRUM_LANES) {
    const steps = stepsByLane[lane];
    if (!steps) continue;
    for (const step of steps) {
      if (step >= 0 && step < DRUM_STEP_COUNT) {
        pattern[lane][step] = true;
      }
    }
  }
  return pattern;
}

export function cloneDrumPattern(pattern: DrumPattern): DrumPattern {
  return {
    kick: normalizeDrumRow(pattern.kick),
    snare: normalizeDrumRow(pattern.snare),
    hihat: normalizeDrumRow(pattern.hihat),
    clap: normalizeDrumRow(pattern.clap),
  };
}

export function toggleDrumStep(
  pattern: DrumPattern,
  lane: DrumLane,
  step: number
): DrumPattern {
  if (step < 0 || step >= DRUM_STEP_COUNT) return pattern;
  const next = cloneDrumPattern(pattern);
  next[lane][step] = !next[lane][step];
  return next;
}

export function drumPatternHitCount(pattern: DrumPattern): number {
  return ALL_DRUM_LANES.reduce(
    (sum, lane) => sum + pattern[lane].filter(Boolean).length,
    0
  );
}

export function isDrumPatternEmpty(pattern: DrumPattern): boolean {
  return drumPatternHitCount(pattern) === 0;
}

export function drumPatternActiveLanesAtStep(
  pattern: DrumPattern,
  step: number
): DrumLane[] {
  if (step < 0 || step >= DRUM_STEP_COUNT) return [];
  return ALL_DRUM_LANES.filter((lane) => Boolean(pattern[lane][step]));
}

export function drumPatternsEqual(a: DrumPattern, b: DrumPattern): boolean {
  return ALL_DRUM_LANES.every((lane) =>
    a[lane].every((val, idx) => val === b[lane][idx])
  );
}

// MARK: - Musical Surprise Beat Generator

export const SurpriseBeatGenerator = {
  presets: [
    // 1. Dino Stomp Rock
    createDrumPattern({
      kick: [0, 3, 4],
      snare: [2, 6],
      hihat: [0, 1, 2, 3, 4, 5, 6, 7],
      clap: [6],
    }),
    // 2. Disco Party Bounce
    createDrumPattern({
      kick: [0, 2, 4, 6],
      snare: [2, 6],
      hihat: [1, 3, 5, 7],
      clap: [2, 6],
    }),
    // 3. Space Robot Funk
    createDrumPattern({
      kick: [0, 5],
      snare: [2, 6, 7],
      hihat: [0, 1, 3, 4, 5],
      clap: [2, 4],
    }),
    // 4. Jungle Party Parade
    createDrumPattern({
      kick: [0, 3, 6],
      snare: [4],
      hihat: [0, 2, 4, 5, 7],
      clap: [1, 5, 7],
    }),
    // 5. Cozy Acoustic Tap
    createDrumPattern({
      kick: [0, 4],
      snare: [2],
      hihat: [0, 2, 4, 6],
      clap: [6],
    }),
    // 6. Super Hero Finale
    createDrumPattern({
      kick: [0, 1, 4, 5],
      snare: [2, 6],
      hihat: [0, 2, 3, 4, 6, 7],
      clap: [2, 6, 7],
    }),
  ] as readonly DrumPattern[],

  /** Returns a fresh, groovy pattern guaranteed to differ from `current`. */
  nextBeat(current: DrumPattern, rng: () => number = Math.random): DrumPattern {
    const candidates = this.presets.filter(
      (preset) => !drumPatternsEqual(preset, current)
    );
    const pool = candidates.length > 0 ? candidates : this.presets;
    const index = Math.floor(Math.min(Math.max(rng(), 0), 0.999999) * pool.length);
    return cloneDrumPattern(pool[index] ?? this.presets[0]);
  },
};

// MARK: - CustomSampleMetadata Helper

export function detectedNoteLabel(meta: CustomSampleMetadata): string | null {
  if (meta.detectedPitchHz == null) return null;
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const clamped = Math.min(Math.max(Math.round(meta.rootMidiNote), 0), 127);
  const octave = Math.floor(clamped / 12) - 1;
  return `${names[clamped % 12]}${octave}`;
}

// MARK: - Default Parrot Draft & NoteEvent Factory

export function createDefaultParrotDraft(
  overrides?: Partial<ParrotDraft>
): ParrotDraft {
  return {
    fx: overrides?.fx ?? 'normal',
    startBeat: wrappedBeat(overrides?.startBeat ?? 0),
    repeatEveryBar: overrides?.repeatEveryBar ?? false,
    isQuickClip: overrides?.isQuickClip ?? false,
  };
}

export function createNoteEvent(params: {
  id?: string;
  midiNote: number;
  velocity?: number;
  startBeat: number;
  durationBeats?: number;
  instrumentVoice?: SynthVoice;
  layerID?: string | null;
}): NoteEvent {
  return {
    id: params.id ?? generateId(),
    midiNote: Math.min(Math.max(Math.round(params.midiNote), 0), 127),
    velocity: Math.min(Math.max(Math.round(params.velocity ?? 100), 1), 127),
    startBeat: wrappedBeat(params.startBeat),
    durationBeats: Math.max(0.0625, params.durationBeats ?? 0.5),
    instrumentVoice: params.instrumentVoice ?? 'sparkleKeytar',
    layerID: params.layerID ?? null,
  };
}

// MARK: - Blank Song & 4 Curated Starters (Exact Swift Port)

export function createBlankSong(
  vibe: BandVibe = 'showtime',
  bpm?: number
): SongProject {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    title: 'New Song',
    createdAt: now,
    updatedAt: now,
    bpm: clampBpm(bpm ?? BandVibeMeta[vibe].defaultBpm),
    vibe,
    drumPattern: createEmptyDrumPattern(),
    bassNotes: [],
    synthNotes: [],
    synthVoice: vibe === 'cozyCraft' ? 'kalimbaBell' : 'sparkleKeytar',
    bassLayers: [],
    synthLayers: [],
    parrotClips: [],
    selectedParrotClipID: null,
    parrotDraft: createDefaultParrotDraft(),
    customSample: null,
    mutedMembers: [],
    soloMember: null,
  };
}

export interface StarterGrooveMetaInfo {
  id: StarterGroove;
  displayName: string;
  vibe: BandVibe;
  bpm: number;
}

export const STARTER_GROOVES: Record<StarterGroove, StarterGrooveMetaInfo> = {
  dinoStomp: {
    id: 'dinoStomp',
    displayName: 'Dino Stomp',
    vibe: 'showtime',
    bpm: 110,
  },
  spaceFunk: {
    id: 'spaceFunk',
    displayName: 'Space Funk',
    vibe: 'showtime',
    bpm: 105,
  },
  unicornPop: {
    id: 'unicornPop',
    displayName: 'Unicorn Pop',
    vibe: 'showtime',
    bpm: 115,
  },
  cozyMarimba: {
    id: 'cozyMarimba',
    displayName: 'Cozy Marimba',
    vibe: 'cozyCraft',
    bpm: 88,
  },
};

function withStarterLayers(project: SongProject): SongProject {
  return adoptStrayNotes(project, 'Starter');
}

export function dinoStomp(): SongProject {
  const now = new Date().toISOString();
  const drums = createDrumPattern({
    kick: [0, 3, 4, 6],
    snare: [2, 6],
    hihat: [0, 1, 2, 3, 4, 5, 6, 7],
    clap: [2, 6],
  });
  const bass: NoteEvent[] = [
    // Bar 1 (C)
    createNoteEvent({ midiNote: 36, velocity: 112, startBeat: 0.0, durationBeats: 1.5, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 36, velocity: 100, startBeat: 2.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 43, velocity: 105, startBeat: 3.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    // Bar 2 (F)
    createNoteEvent({ midiNote: 41, velocity: 112, startBeat: 4.0, durationBeats: 1.5, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 41, velocity: 100, startBeat: 6.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 43, velocity: 105, startBeat: 7.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    // Bar 3 (G)
    createNoteEvent({ midiNote: 43, velocity: 114, startBeat: 8.0, durationBeats: 1.5, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 45, velocity: 104, startBeat: 10.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 43, velocity: 108, startBeat: 11.0, durationBeats: 0.75, instrumentVoice: 'funkyPiano' }),
    // Bar 4 (C)
    createNoteEvent({ midiNote: 36, velocity: 115, startBeat: 12.0, durationBeats: 1.5, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 48, velocity: 108, startBeat: 14.0, durationBeats: 1.5, instrumentVoice: 'funkyPiano' }),
  ];
  const synth: NoteEvent[] = [
    createNoteEvent({ midiNote: 60, velocity: 108, startBeat: 0.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 64, velocity: 104, startBeat: 1.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 67, velocity: 112, startBeat: 2.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 69, velocity: 110, startBeat: 4.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 67, velocity: 104, startBeat: 5.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 65, velocity: 108, startBeat: 6.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 67, velocity: 112, startBeat: 8.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 64, velocity: 104, startBeat: 9.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 62, velocity: 108, startBeat: 10.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 60, velocity: 115, startBeat: 12.0, durationBeats: 2.0, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 72, velocity: 112, startBeat: 14.5, durationBeats: 1.0, instrumentVoice: 'sparkleKeytar' }),
  ];

  return withStarterLayers({
    ...createBlankSong('showtime', 110),
    title: 'Dino Stomp',
    createdAt: now,
    updatedAt: now,
    drumPattern: drums,
    bassNotes: bass,
    synthNotes: synth,
    synthVoice: 'sparkleKeytar',
  });
}

export function spaceFunk(): SongProject {
  const now = new Date().toISOString();
  const drums = createDrumPattern({
    kick: [0, 2, 5],
    snare: [2, 6],
    hihat: [0, 1, 3, 4, 5, 7],
    clap: [6],
  });
  const bass: NoteEvent[] = [
    createNoteEvent({ midiNote: 36, velocity: 110, startBeat: 0.0, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 48, velocity: 102, startBeat: 1.0, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 43, velocity: 106, startBeat: 2.5, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 46, velocity: 104, startBeat: 3.5, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 36, velocity: 110, startBeat: 4.0, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 48, velocity: 102, startBeat: 5.5, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 41, velocity: 108, startBeat: 6.5, durationBeats: 1.0, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 43, velocity: 110, startBeat: 8.0, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 45, velocity: 104, startBeat: 10.0, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 36, velocity: 112, startBeat: 12.0, durationBeats: 1.0, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 43, velocity: 106, startBeat: 14.0, durationBeats: 1.0, instrumentVoice: 'spaceSynth' }),
  ];
  const synth: NoteEvent[] = [
    createNoteEvent({ midiNote: 64, velocity: 104, startBeat: 0.5, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 67, velocity: 110, startBeat: 1.5, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 72, velocity: 112, startBeat: 3.0, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 71, velocity: 102, startBeat: 5.0, durationBeats: 0.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 69, velocity: 106, startBeat: 6.0, durationBeats: 1.0, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 67, velocity: 110, startBeat: 8.5, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 64, velocity: 104, startBeat: 10.5, durationBeats: 0.75, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 60, velocity: 114, startBeat: 12.5, durationBeats: 1.5, instrumentVoice: 'spaceSynth' }),
    createNoteEvent({ midiNote: 67, velocity: 108, startBeat: 14.5, durationBeats: 1.0, instrumentVoice: 'spaceSynth' }),
  ];

  return withStarterLayers({
    ...createBlankSong('showtime', 105),
    title: 'Space Funk',
    createdAt: now,
    updatedAt: now,
    drumPattern: drums,
    bassNotes: bass,
    synthNotes: synth,
    synthVoice: 'spaceSynth',
  });
}

export function unicornPop(): SongProject {
  const now = new Date().toISOString();
  const drums = createDrumPattern({
    kick: [0, 4],
    snare: [2, 6],
    hihat: [1, 3, 5, 7],
    clap: [2, 6, 7],
  });
  const bass: NoteEvent[] = [
    createNoteEvent({ midiNote: 48, velocity: 108, startBeat: 0.0, durationBeats: 2.0, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 45, velocity: 104, startBeat: 4.0, durationBeats: 2.0, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 41, velocity: 106, startBeat: 8.0, durationBeats: 2.0, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 43, velocity: 108, startBeat: 12.0, durationBeats: 2.0, instrumentVoice: 'funkyPiano' }),
    createNoteEvent({ midiNote: 43, velocity: 102, startBeat: 14.5, durationBeats: 1.0, instrumentVoice: 'funkyPiano' }),
  ];
  const synth: NoteEvent[] = [
    createNoteEvent({ midiNote: 67, velocity: 108, startBeat: 0.0, durationBeats: 0.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 69, velocity: 108, startBeat: 0.5, durationBeats: 0.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 72, velocity: 114, startBeat: 1.0, durationBeats: 1.0, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 69, velocity: 106, startBeat: 4.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 67, velocity: 106, startBeat: 5.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 64, velocity: 110, startBeat: 6.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 65, velocity: 108, startBeat: 8.0, durationBeats: 0.75, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 69, velocity: 110, startBeat: 9.0, durationBeats: 1.0, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 67, velocity: 112, startBeat: 12.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
    createNoteEvent({ midiNote: 72, velocity: 115, startBeat: 14.0, durationBeats: 1.5, instrumentVoice: 'sparkleKeytar' }),
  ];

  return withStarterLayers({
    ...createBlankSong('showtime', 115),
    title: 'Unicorn Pop',
    createdAt: now,
    updatedAt: now,
    drumPattern: drums,
    bassNotes: bass,
    synthNotes: synth,
    synthVoice: 'sparkleKeytar',
  });
}

export function cozyMarimba(): SongProject {
  const now = new Date().toISOString();
  const drums = createDrumPattern({
    kick: [0, 4],
    snare: [],
    hihat: [0, 2, 4, 6],
    clap: [4],
  });
  const bass: NoteEvent[] = [
    createNoteEvent({ midiNote: 36, velocity: 84, startBeat: 0.0, durationBeats: 3.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 41, velocity: 82, startBeat: 4.0, durationBeats: 3.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 45, velocity: 82, startBeat: 8.0, durationBeats: 3.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 43, velocity: 84, startBeat: 12.0, durationBeats: 3.5, instrumentVoice: 'kalimbaBell' }),
  ];
  const synth: NoteEvent[] = [
    createNoteEvent({ midiNote: 60, velocity: 86, startBeat: 0.0, durationBeats: 1.0, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 64, velocity: 84, startBeat: 1.0, durationBeats: 1.0, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 67, velocity: 88, startBeat: 2.0, durationBeats: 1.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 65, velocity: 84, startBeat: 4.0, durationBeats: 1.0, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 69, velocity: 88, startBeat: 5.0, durationBeats: 1.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 67, velocity: 86, startBeat: 8.0, durationBeats: 1.0, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 64, velocity: 84, startBeat: 9.0, durationBeats: 1.5, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 62, velocity: 82, startBeat: 12.0, durationBeats: 1.0, instrumentVoice: 'kalimbaBell' }),
    createNoteEvent({ midiNote: 60, velocity: 88, startBeat: 13.5, durationBeats: 2.0, instrumentVoice: 'kalimbaBell' }),
  ];

  return withStarterLayers({
    ...createBlankSong('cozyCraft', 88),
    title: 'Cozy Marimba',
    createdAt: now,
    updatedAt: now,
    drumPattern: drums,
    bassNotes: bass,
    synthNotes: synth,
    synthVoice: 'kalimbaBell',
  });
}

export function createStarterSong(groove: StarterGroove): SongProject {
  switch (groove) {
    case 'dinoStomp':
      return dinoStomp();
    case 'spaceFunk':
      return spaceFunk();
    case 'unicornPop':
      return unicornPop();
    case 'cozyMarimba':
      return cozyMarimba();
  }
}

// MARK: - SongProject Queries

export function songIsEmpty(project: SongProject): boolean {
  return (
    !sectionHasContent(getSectionData(project, 'A')) &&
    !sectionHasContent(getSectionData(project, 'B')) &&
    project.parrotClips.length === 0
  );
}

export function songHasContentForMember(
  project: SongProject,
  member: BandMember
): boolean {
  switch (member) {
    case 'dinoDrummer':
      return getDrumResolution(project) === 16 && project.drumPattern16
        ? !isDrumPatternEmpty(project.drumPattern16)
        : !isDrumPatternEmpty(project.drumPattern);
    case 'bassBear':
      return project.bassNotes.length > 0;
    case 'synthUnicorn':
      return project.synthNotes.length > 0;
    case 'sillyParrot':
      return project.parrotClips.length > 0;
  }
}

export function isMemberAudible(
  project: SongProject,
  member: BandMember
): boolean {
  if (project.soloMember !== null) {
    return project.soloMember === member;
  }
  return !project.mutedMembers.includes(member);
}

export function layersForMember(
  project: SongProject,
  member: BandMember
): TrackLayer[] {
  if (member === 'bassBear') return project.bassLayers;
  if (member === 'synthUnicorn') return project.synthLayers;
  return [];
}

export function notesForMember(
  project: SongProject,
  member: BandMember
): NoteEvent[] {
  if (member === 'bassBear') return project.bassNotes;
  if (member === 'synthUnicorn') return project.synthNotes;
  return [];
}

function filterAudibleNotes(
  notes: NoteEvent[],
  layers: TrackLayer[]
): NoteEvent[] {
  const mutedIds = new Set(
    layers.filter((l) => l.isMuted).map((l) => l.id)
  );
  if (mutedIds.size === 0) return notes;
  return notes.filter((n) => !n.layerID || !mutedIds.has(n.layerID));
}

export function audibleBassNotes(project: SongProject): NoteEvent[] {
  return filterAudibleNotes(project.bassNotes, project.bassLayers);
}

export function audibleSynthNotes(project: SongProject): NoteEvent[] {
  return filterAudibleNotes(project.synthNotes, project.synthLayers);
}

export function audibleNotesInSection(
  section: SongSectionData,
  member: 'bassBear' | 'synthUnicorn'
): NoteEvent[] {
  return member === 'bassBear'
    ? filterAudibleNotes(section.bassNotes, section.bassLayers)
    : filterAudibleNotes(section.synthNotes, section.synthLayers);
}

// MARK: - Layer & Note Editing Helpers

function nextNumberAfter(names: string[]): number {
  const used = new Set<number>();
  for (const name of names) {
    const tail = name.trim().split(/\s+/).pop();
    if (tail && /^\d+$/.test(tail)) {
      used.add(Number.parseInt(tail, 10));
    }
  }
  let number = names.length + 1;
  while (used.has(number)) {
    number += 1;
  }
  return number;
}

function nextLayerColor(layers: TrackLayer[]): string {
  const used = new Set(layers.map((l) => l.colorHex));
  const unused = TRACK_LAYER_PALETTE.find((hex) => !used.has(hex));
  return unused ?? TRACK_LAYER_PALETTE[layers.length % TRACK_LAYER_PALETTE.length];
}

function setMemberPart(
  project: SongProject,
  member: BandMember,
  notes: NoteEvent[],
  layers: TrackLayer[]
): SongProject {
  const sortedNotes = [...notes].sort((a, b) => a.startBeat - b.startBeat);
  const now = new Date().toISOString();
  if (member === 'bassBear') {
    return {
      ...project,
      bassNotes: sortedNotes,
      bassLayers: layers,
      updatedAt: now,
    };
  }
  if (member === 'synthUnicorn') {
    return {
      ...project,
      synthNotes: sortedNotes,
      synthLayers: layers,
      updatedAt: now,
    };
  }
  return project;
}

/**
 * Adopts notes without a known `TrackLayer` into a new layer (e.g. starters or Free Play transfers).
 */
export function adoptStrayNotes(
  project: SongProject,
  name?: string
): SongProject {
  let next = project;
  for (const member of ['bassBear', 'synthUnicorn'] as const) {
    const notes = notesForMember(next, member);
    let layers = [...layersForMember(next, member)];
    const known = new Set(layers.map((l) => l.id));
    const strayIndices: number[] = [];
    notes.forEach((n, idx) => {
      if (!n.layerID || !known.has(n.layerID)) {
        strayIndices.push(idx);
      }
    });
    if (strayIndices.length === 0) continue;

    if (strayIndices.length === notes.length) {
      layers = [];
    }

    const layerId = generateId();
    const firstStray = notes[strayIndices[0]];
    const updatedNotes = notes.map((note, idx) =>
      strayIndices.includes(idx) ? { ...note, layerID: layerId } : note
    );
    const layer: TrackLayer = {
      id: layerId,
      name: name ?? `Layer ${nextNumberAfter(layers.map((l) => l.name))}`,
      member,
      voice: firstStray.instrumentVoice,
      colorHex: nextLayerColor(layers),
      isMuted: false,
      createdAt: next.createdAt,
    };
    layers.push(layer);
    next = setMemberPart(next, member, updatedNotes, layers);
  }
  return next;
}

/**
 * Integrates the result of a 4-bar recording pass: any notes in `mergedNotes`
 * whose IDs weren't already present become a brand-new `TrackLayer`.
 */
export function addRecordedLayer(
  project: SongProject,
  member: BandMember,
  mergedNotes: NoteEvent[]
): SongProject {
  if (member !== 'bassBear' && member !== 'synthUnicorn') return project;
  const knownNoteIds = new Set(notesForMember(project, member).map((n) => n.id));
  const layers = [...layersForMember(project, member)];
  const notes = mergedNotes.map((n) => ({ ...n }));
  const freshIndices: number[] = [];

  notes.forEach((n, idx) => {
    if (!knownNoteIds.has(n.id)) {
      freshIndices.push(idx);
    }
  });

  if (freshIndices.length > 0) {
    const firstFresh = notes[freshIndices[0]];
    const candidateTag = firstFresh.layerID;
    const tag =
      candidateTag && !layers.some((l) => l.id === candidateTag)
        ? candidateTag
        : generateId();
    const voice = firstFresh.instrumentVoice;

    for (const idx of freshIndices) {
      notes[idx] = { ...notes[idx], layerID: tag };
    }

    const num = nextNumberAfter(layers.map((l) => l.name));
    const prefix =
      member === 'bassBear' ? 'Bass' : SynthVoiceMeta[voice].displayName;

    layers.push({
      id: tag,
      name: `${prefix} ${num}`,
      member,
      voice,
      colorHex: nextLayerColor(layers),
      isMuted: false,
      createdAt: new Date().toISOString(),
    });
  }

  return setMemberPart(project, member, notes, layers);
}

/** Creates an empty layer for Bass Bear or Synth Unicorn so notes can be painted onto it. */
export function createLayer(
  project: SongProject,
  member: BandMember,
  voice?: SynthVoice
): { project: SongProject; layer: TrackLayer | null } {
  if (member !== 'bassBear' && member !== 'synthUnicorn') {
    return { project, layer: null };
  }
  const layers = [...layersForMember(project, member)];
  const chosenVoice: SynthVoice =
    member === 'bassBear' ? 'funkyPiano' : (voice ?? project.synthVoice);
  const num = nextNumberAfter(layers.map((l) => l.name));
  const prefix =
    member === 'bassBear' ? 'Bass' : SynthVoiceMeta[chosenVoice].displayName;
  const layer: TrackLayer = {
    id: generateId(),
    name: `${prefix} ${num}`,
    member,
    voice: chosenVoice,
    colorHex: nextLayerColor(layers),
    isMuted: false,
    createdAt: new Date().toISOString(),
  };
  layers.push(layer);
  return {
    project: setMemberPart(project, member, notesForMember(project, member), layers),
    layer,
  };
}

export function toggleLayerMute(
  project: SongProject,
  member: BandMember,
  layerID: string
): SongProject {
  const layers = layersForMember(project, member);
  if (!layers.some((l) => l.id === layerID)) return project;
  const nextLayers = layers.map((l) =>
    l.id === layerID ? { ...l, isMuted: !l.isMuted } : l
  );
  return setMemberPart(project, member, notesForMember(project, member), nextLayers);
}

export function deleteLayer(
  project: SongProject,
  member: BandMember,
  layerID: string
): SongProject {
  const layers = layersForMember(project, member);
  if (!layers.some((l) => l.id === layerID)) return project;
  const nextLayers = layers.filter((l) => l.id !== layerID);
  const nextNotes = notesForMember(project, member).filter(
    (n) => n.layerID !== layerID
  );
  return setMemberPart(project, member, nextNotes, nextLayers);
}

export function swapLayerVoice(
  project: SongProject,
  layerID: string,
  voice: SynthVoice
): SongProject {
  const layers = project.synthLayers;
  if (!layers.some((l) => l.id === layerID)) return project;
  const nextLayers = layers.map((l) =>
    l.id === layerID ? { ...l, voice } : l
  );
  const nextNotes = project.synthNotes.map((n) =>
    n.layerID === layerID ? { ...n, instrumentVoice: voice } : n
  );
  return setMemberPart(project, 'synthUnicorn', nextNotes, nextLayers);
}

export const setLayerVoice = swapLayerVoice;

/** Shifts every note in `layerID` by `deltaBeats`, wrapping cleanly inside `[0, 16)`. */
export function nudgeLayer(
  project: SongProject,
  member: BandMember,
  layerID: string,
  deltaBeats: number
): SongProject {
  if (!Number.isFinite(deltaBeats)) return project;
  const layers = layersForMember(project, member);
  if (!layers.some((l) => l.id === layerID)) return project;
  const nextNotes = notesForMember(project, member).map((n) =>
    n.layerID === layerID
      ? { ...n, startBeat: wrappedBeat(n.startBeat + deltaBeats) }
      : n
  );
  return setMemberPart(project, member, nextNotes, layers);
}

/** Snaps every note start in `layerID` to the nearest `gridBeats` line inside `[0, 16)`. */
export function quantiseLayer(
  project: SongProject,
  member: BandMember,
  layerID: string,
  gridBeats = 0.5
): SongProject {
  if (!Number.isFinite(gridBeats) || gridBeats <= 0) return project;
  const layers = layersForMember(project, member);
  if (!layers.some((l) => l.id === layerID)) return project;
  const nextNotes = notesForMember(project, member).map((n) => {
    if (n.layerID !== layerID) return n;
    const snapped = wrappedBeat(Math.round(n.startBeat / gridBeats) * gridBeats);
    return {
      ...n,
      startBeat: snapped,
      durationBeats: Math.max(0.125, n.durationBeats),
    };
  });
  return setMemberPart(project, member, nextNotes, layers);
}

export const quantizeLayer = quantiseLayer;

/** Paints one note into an existing layer. No-op if `layerID` does not exist. */
export function addNoteToLayer(
  project: SongProject,
  member: BandMember,
  layerID: string,
  params: {
    midiNote: number;
    startBeat: number;
    durationBeats?: number;
    velocity?: number;
    id?: string;
  }
): SongProject {
  if (!Number.isFinite(params.startBeat)) return project;
  const duration = params.durationBeats ?? 0.5;
  if (!Number.isFinite(duration)) return project;

  const layers = layersForMember(project, member);
  const targetLayer = layers.find((l) => l.id === layerID);
  if (!targetLayer) return project;

  const note = createNoteEvent({
    id: params.id,
    midiNote: Math.min(Math.max(Math.round(params.midiNote), 0), 127),
    velocity: Math.min(Math.max(Math.round(params.velocity ?? 104), 1), 127),
    startBeat: wrappedBeat(params.startBeat),
    durationBeats: Math.min(Math.max(duration, 0.125), TOTAL_LOOP_BEATS),
    instrumentVoice: targetLayer.voice,
    layerID,
  });

  const nextNotes = [...notesForMember(project, member), note];
  return setMemberPart(project, member, nextNotes, layers);
}

export function deleteNote(
  project: SongProject,
  member: BandMember,
  noteID: string
): SongProject {
  const notes = notesForMember(project, member);
  if (!notes.some((n) => n.id === noteID)) return project;
  const nextNotes = notes.filter((n) => n.id !== noteID);
  return setMemberPart(project, member, nextNotes, layersForMember(project, member));
}

// MARK: - Silly Parrot Clips (Up to 6 Clips + Auto-Placement)

/** Whether `clip` is audible at `beat` when playing at `bpm`. */
export function parrotClipSoundsAtBeat(
  clip: ParrotClipEntry,
  beat: number,
  bpm: number
): boolean {
  const period = clip.repeatEveryBar ? BEATS_PER_BAR : TOTAL_LOOP_BEATS;
  const length = clip.isQuickClip
    ? Math.min(Math.max((clip.durationSec * bpm) / 60, 0.5), period)
    : period;
  const offset = wrappedBeat(beat - clip.startBeat) % period;
  return offset < length;
}

/** First open beat in `PARROT_START_CHOICES` where no clip sounds, or at least none begins. */
export function nextParrotStartBeat(project: SongProject): number {
  const silentChoice = PARROT_START_CHOICES.find(
    (beat) =>
      !project.parrotClips.some((clip) =>
        parrotClipSoundsAtBeat(clip, beat, project.bpm)
      )
  );
  if (silentChoice !== undefined) return silentChoice;

  const freeStartChoice = PARROT_START_CHOICES.find(
    (beat) => !project.parrotClips.some((clip) => clip.startBeat === beat)
  );
  return freeStartChoice ?? 0;
}

export function getSelectedParrotClip(
  project: SongProject
): ParrotClipEntry | null {
  if (!project.selectedParrotClipID) return null;
  return (
    project.parrotClips.find((c) => c.id === project.selectedParrotClipID) ??
    null
  );
}

export function getParrotFX(project: SongProject): ParrotVoiceFX {
  return getSelectedParrotClip(project)?.fx ?? project.parrotDraft.fx;
}

export function getParrotStartBeat(project: SongProject): number {
  return getSelectedParrotClip(project)?.startBeat ?? project.parrotDraft.startBeat;
}

export function getParrotRepeatEveryBar(project: SongProject): boolean {
  return (
    getSelectedParrotClip(project)?.repeatEveryBar ??
    project.parrotDraft.repeatEveryBar
  );
}

export function hasRoomForParrotClip(project: SongProject): boolean {
  return project.parrotClips.length < MAX_PARROT_CLIPS;
}

export function selectParrotClip(
  project: SongProject,
  clipId: string | null
): SongProject {
  if (!clipId || !project.parrotClips.some((c) => c.id === clipId)) {
    return project;
  }
  return {
    ...project,
    selectedParrotClipID: clipId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Adds a finished Silly Parrot take and selects it.
 * - First quick clip uses the child's pre-selected draft position & repeat setting.
 * - Subsequent quick clips auto-place on `nextParrotStartBeat`.
 * - Up to 6 clips: when full, a quick clip is refused (`clip: null`), while a 4-bar sync
 *   take replaces the currently selected clip (preserving its name).
 */
export function addParrotTake(
  project: SongProject,
  params: {
    id?: string;
    filename: string;
    isQuickClip: boolean;
    durationSec: number;
  }
): { project: SongProject; clip: ParrotClipEntry | null } {
  const hasRoom = hasRoomForParrotClip(project);
  if (!hasRoom && params.isQuickClip) {
    return { project, clip: null };
  }

  const isFirst = project.parrotClips.length === 0;
  const startBeat = !params.isQuickClip
    ? 0
    : isFirst
      ? wrappedBeat(project.parrotDraft.startBeat)
      : nextParrotStartBeat(project);
  const repeatEveryBar =
    params.isQuickClip && isFirst && project.parrotDraft.repeatEveryBar;
  const safeDuration = Number.isFinite(params.durationSec)
    ? Math.max(0, params.durationSec)
    : 0;

  let clip: ParrotClipEntry = {
    id: params.id ?? generateId(),
    name: `Voice ${nextNumberAfter(project.parrotClips.map((c) => c.name))}`,
    filename: params.filename,
    startBeat,
    repeatEveryBar,
    isQuickClip: params.isQuickClip,
    fx: getParrotFX(project),
    isMuted: false,
    durationSec: safeDuration,
  };

  let nextClips: ParrotClipEntry[];
  if (hasRoom) {
    nextClips = [...project.parrotClips, clip];
  } else {
    const selectedIdx = project.parrotClips.findIndex(
      (c) => c.id === project.selectedParrotClipID
    );
    const replaceIdx = selectedIdx >= 0 ? selectedIdx : project.parrotClips.length - 1;
    clip = { ...clip, name: project.parrotClips[replaceIdx].name };
    nextClips = project.parrotClips.map((existing, idx) =>
      idx === replaceIdx ? clip : existing
    );
  }

  return {
    project: {
      ...project,
      parrotClips: nextClips,
      selectedParrotClipID: clip.id,
      parrotDraft: createDefaultParrotDraft(),
      updatedAt: new Date().toISOString(),
    },
    clip,
  };
}

export function updateParrotClip(
  project: SongProject,
  clipId: string,
  changes: Partial<
    Pick<
      ParrotClipEntry,
      'name' | 'startBeat' | 'repeatEveryBar' | 'fx' | 'isMuted' | 'durationSec'
    >
  >
): SongProject {
  if (!project.parrotClips.some((c) => c.id === clipId)) return project;
  const nextClips = project.parrotClips.map((clip) => {
    if (clip.id !== clipId) return clip;
    return {
      ...clip,
      ...changes,
      startBeat:
        changes.startBeat !== undefined
          ? wrappedBeat(changes.startBeat)
          : clip.startBeat,
      durationSec:
        changes.durationSec !== undefined && Number.isFinite(changes.durationSec)
          ? Math.max(0, changes.durationSec)
          : clip.durationSec,
    };
  });
  return {
    ...project,
    parrotClips: nextClips,
    updatedAt: new Date().toISOString(),
  };
}

export function deleteParrotClip(
  project: SongProject,
  clipId: string
): SongProject {
  if (!project.parrotClips.some((c) => c.id === clipId)) return project;
  const nextClips = project.parrotClips.filter((c) => c.id !== clipId);

  if (nextClips.length === 0) {
    const lastSelected =
      getSelectedParrotClip(project) ??
      project.parrotClips[project.parrotClips.length - 1];
    return {
      ...project,
      parrotClips: [],
      selectedParrotClipID: null,
      parrotDraft: createDefaultParrotDraft({ fx: lastSelected?.fx ?? 'normal' }),
      updatedAt: new Date().toISOString(),
    };
  }

  const stillSelected = nextClips.some(
    (c) => c.id === project.selectedParrotClipID
  );
  return {
    ...project,
    parrotClips: nextClips,
    selectedParrotClipID: stillSelected
      ? project.selectedParrotClipID
      : nextClips[nextClips.length - 1].id,
    updatedAt: new Date().toISOString(),
  };
}

// MARK: - Pro Jam (Ages 7-10) Scales, 16-Step Drums, Mixer, FX & Song Sections

export interface ScaleDefinition {
  id: ScaleId;
  label: string;
  shortLabel: string;
  emoji: string;
  vibeHint: string;
  rootPitchClass: number;
  /** Pitch classes 0..11 belonging to this scale (empty = all chromatic notes allowed). */
  pitchClasses: readonly number[];
}

export const ALL_SCALES: readonly ScaleId[] = [
  'free',
  'cMajor',
  'aMinor',
  'cPentatonic',
  'cBlues',
  'dDorian',
];

export const SCALE_DEFINITIONS: Record<ScaleId, ScaleDefinition> = {
  free: {
    id: 'free',
    label: 'All Keys',
    shortLabel: 'Free',
    emoji: '🌈',
    vibeHint: 'Every white & black key',
    rootPitchClass: 0,
    pitchClasses: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
  cMajor: {
    id: 'cMajor',
    label: 'C Major',
    shortLabel: 'C Maj',
    emoji: '☀️',
    vibeHint: 'Bright pop & happy melodies',
    rootPitchClass: 0,
    pitchClasses: [0, 2, 4, 5, 7, 9, 11],
  },
  aMinor: {
    id: 'aMinor',
    label: 'A Minor',
    shortLabel: 'A Min',
    emoji: '🌙',
    vibeHint: 'Epic, mysterious & cinematic',
    rootPitchClass: 9,
    pitchClasses: [0, 2, 4, 5, 7, 9, 11],
  },
  cPentatonic: {
    id: 'cPentatonic',
    label: 'C Pentatonic',
    shortLabel: 'Penta',
    emoji: '✨',
    vibeHint: 'Zero wrong notes — instant solos!',
    rootPitchClass: 0,
    pitchClasses: [0, 2, 4, 7, 9],
  },
  cBlues: {
    id: 'cBlues',
    label: 'C Blues',
    shortLabel: 'Blues',
    emoji: '🎷',
    vibeHint: 'Cool rock & jazz riffs',
    rootPitchClass: 0,
    pitchClasses: [0, 3, 5, 6, 7, 10],
  },
  dDorian: {
    id: 'dDorian',
    label: 'D Dorian',
    shortLabel: 'Funk',
    emoji: '🕺',
    vibeHint: 'Groovy funk & video-game vibes',
    rootPitchClass: 2,
    pitchClasses: [0, 2, 4, 5, 7, 9, 11],
  },
};

export function isMidiInScale(scale: ScaleId, midiNote: number): boolean {
  if (scale === 'free') return true;
  const pc = ((Math.round(midiNote) % 12) + 12) % 12;
  return SCALE_DEFINITIONS[scale].pitchClasses.includes(pc);
}

export function isScaleRoot(scale: ScaleId, midiNote: number): boolean {
  if (scale === 'free') return false;
  const pc = ((Math.round(midiNote) % 12) + 12) % 12;
  return pc === SCALE_DEFINITIONS[scale].rootPitchClass;
}

/** Expanded 6 diatonic chords for Pro Jam Synth Unicorn (I, ii, iii, IV, V, vi). */
export const PRO_MAGIC_CHORDS: readonly MagicChordPreset[] = [
  { id: 'cHappy', title: 'C Major', shortSymbol: 'C', emoji: '☀️', colorHex: '#FF595E', midiNotes: [60, 64, 67] },
  { id: 'dmWarm', title: 'D Minor', shortSymbol: 'Dm', emoji: '🍂', colorHex: '#FB923C', midiNotes: [62, 65, 69] },
  { id: 'emCool', title: 'E Minor', shortSymbol: 'Em', emoji: '🌊', colorHex: '#FACC15', midiNotes: [64, 67, 71] },
  { id: 'fBright', title: 'F Major', shortSymbol: 'F', emoji: '🌈', colorHex: '#34D399', midiNotes: [65, 69, 72] },
  { id: 'gRock', title: 'G Major', shortSymbol: 'G', emoji: '⚡', colorHex: '#38BDF8', midiNotes: [67, 71, 74] },
  { id: 'amDreamy', title: 'A Minor', shortSymbol: 'Am', emoji: '🌙', colorHex: '#C084FC', midiNotes: [69, 72, 76] },
];

export const DEFAULT_FX_SETTINGS: MasterFxSettings = {
  filterCutoffHz: 18000,
  reverbMix: 0.14,
  delayMix: 0,
};

export function getMasterFxSettings(project: SongProject): MasterFxSettings {
  const fx = project.fxSettings;
  if (!fx) return { ...DEFAULT_FX_SETTINGS };
  return {
    filterCutoffHz: Number.isFinite(fx.filterCutoffHz)
      ? Math.min(18000, Math.max(400, fx.filterCutoffHz))
      : DEFAULT_FX_SETTINGS.filterCutoffHz,
    reverbMix: Number.isFinite(fx.reverbMix)
      ? Math.min(0.6, Math.max(0, fx.reverbMix))
      : DEFAULT_FX_SETTINGS.reverbMix,
    delayMix: Number.isFinite(fx.delayMix)
      ? Math.min(0.5, Math.max(0, fx.delayMix))
      : DEFAULT_FX_SETTINGS.delayMix,
  };
}

export function getMemberVolume(
  project: SongProject,
  member: BandMember
): number {
  const raw = project.memberVolumes?.[member];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.0;
  return Math.min(1.0, Math.max(0, raw));
}

export function getSwingAmount(project: SongProject): number {
  const raw = project.swingAmount;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(0.5, Math.max(0, raw));
}

export function getDrumResolution(project: SongProject): DrumResolution {
  return project.drumResolution === 16 ? 16 : 8;
}

function normalizeDrumRow16(row?: boolean[]): boolean[] {
  const out = Array.from({ length: DRUM_STEP_COUNT_16 }, () => false);
  if (!Array.isArray(row)) return out;
  for (let i = 0; i < Math.min(row.length, DRUM_STEP_COUNT_16); i++) {
    out[i] = Boolean(row[i]);
  }
  return out;
}

export function createEmptyDrumPattern16(): DrumPattern {
  return {
    kick: Array.from({ length: DRUM_STEP_COUNT_16 }, () => false),
    snare: Array.from({ length: DRUM_STEP_COUNT_16 }, () => false),
    hihat: Array.from({ length: DRUM_STEP_COUNT_16 }, () => false),
    clap: Array.from({ length: DRUM_STEP_COUNT_16 }, () => false),
  };
}

export function createDrumPattern16(
  stepsByLane: Partial<Record<DrumLane, number[]>>
): DrumPattern {
  const pattern = createEmptyDrumPattern16();
  for (const lane of ALL_DRUM_LANES) {
    const steps = stepsByLane[lane];
    if (!steps) continue;
    for (const step of steps) {
      if (step >= 0 && step < DRUM_STEP_COUNT_16) {
        pattern[lane][step] = true;
      }
    }
  }
  return pattern;
}

export function cloneDrumPattern16(pattern: DrumPattern): DrumPattern {
  return {
    kick: normalizeDrumRow16(pattern.kick),
    snare: normalizeDrumRow16(pattern.snare),
    hihat: normalizeDrumRow16(pattern.hihat),
    clap: normalizeDrumRow16(pattern.clap),
  };
}

/** Expands an 8-step drum grid onto the even 16th-note slots (0, 2, 4, ..., 14). */
export function expandDrum8To16(pattern8: DrumPattern): DrumPattern {
  const out = createEmptyDrumPattern16();
  for (const lane of ALL_DRUM_LANES) {
    for (let s = 0; s < DRUM_STEP_COUNT; s++) {
      out[lane][s * 2] = Boolean(pattern8[lane][s]);
    }
  }
  return out;
}

/** Collapses a 16-step drum grid back into 8 eighth-note steps (OR-merging each pair). */
export function collapseDrum16To8(pattern16: DrumPattern): DrumPattern {
  const out = createEmptyDrumPattern();
  for (const lane of ALL_DRUM_LANES) {
    for (let s = 0; s < DRUM_STEP_COUNT; s++) {
      out[lane][s] = Boolean(pattern16[lane][s * 2] || pattern16[lane][s * 2 + 1]);
    }
  }
  return out;
}

/**
 * Surgically updates ONE 8-step cell inside an existing 16-step drum grid while
 * preserving every untouched 16th-note subdivision across the rest of the bar.
 */
export function syncDrum8CellInto16(
  pattern16: DrumPattern,
  lane: DrumLane,
  step8: number,
  enabled: boolean
): DrumPattern {
  if (step8 < 0 || step8 >= DRUM_STEP_COUNT) return cloneDrumPattern16(pattern16);
  const next = cloneDrumPattern16(pattern16);
  const evenSlot = step8 * 2;
  const oddSlot = evenSlot + 1;
  if (enabled) {
    next[lane][evenSlot] = true;
  } else {
    next[lane][evenSlot] = false;
    next[lane][oddSlot] = false;
  }
  return next;
}

export function getActiveDrumPattern16(project: SongProject): DrumPattern {
  if (project.drumPattern16) {
    return cloneDrumPattern16(project.drumPattern16);
  }
  return expandDrum8To16(project.drumPattern);
}

export function toggleDrum16Step(
  pattern16: DrumPattern,
  lane: DrumLane,
  step: number
): DrumPattern {
  if (step < 0 || step >= DRUM_STEP_COUNT_16) return pattern16;
  const next = cloneDrumPattern16(pattern16);
  next[lane][step] = !next[lane][step];
  return next;
}

export interface ProDrumPreset {
  id: string;
  name: string;
  emoji: string;
  swing: number;
  pattern16: DrumPattern;
}

export const PRO_DRUM_PRESETS: readonly ProDrumPreset[] = [
  {
    id: 'boom-bap',
    name: 'Boom Bap',
    emoji: '🎧',
    swing: 0.25,
    pattern16: createDrumPattern16({
      kick: [0, 7, 10],
      snare: [4, 12],
      hihat: [0, 2, 4, 6, 8, 10, 12, 14, 15],
      clap: [12],
    }),
  },
  {
    id: 'electro-house',
    name: 'Electro',
    emoji: '⚡',
    swing: 0,
    pattern16: createDrumPattern16({
      kick: [0, 4, 8, 12],
      snare: [4, 12],
      hihat: [2, 6, 10, 14, 15],
      clap: [4, 12],
    }),
  },
  {
    id: 'breakbeat',
    name: 'Breakbeat',
    emoji: '🔥',
    swing: 0.25,
    pattern16: createDrumPattern16({
      kick: [0, 6, 10],
      snare: [4, 9, 12, 15],
      hihat: [0, 2, 4, 6, 8, 10, 12, 14],
      clap: [4, 12],
    }),
  },
  {
    id: 'trap-bounce',
    name: 'Hi-Hat Roll',
    emoji: '🚀',
    swing: 0,
    pattern16: createDrumPattern16({
      kick: [0, 6, 10, 11],
      snare: [8],
      hihat: [0, 2, 4, 6, 7, 8, 10, 12, 13, 14, 15],
      clap: [8, 15],
    }),
  },
];

/** Updates an existing Bass or Synth note's startBeat, durationBeats, or pitch cleanly. */
export function updateNoteEvent(
  project: SongProject,
  member: BandMember,
  noteID: string,
  patch: { startBeat?: number; durationBeats?: number; midiNote?: number }
): SongProject {
  if (member !== 'bassBear' && member !== 'synthUnicorn') return project;
  const notes = notesForMember(project, member);
  if (!notes.some((n) => n.id === noteID)) return project;

  const nextNotes = notes.map((n) => {
    if (n.id !== noteID) return n;
    const nextStart =
      patch.startBeat !== undefined && Number.isFinite(patch.startBeat)
        ? wrappedBeat(patch.startBeat)
        : n.startBeat;
    const nextDur =
      patch.durationBeats !== undefined && Number.isFinite(patch.durationBeats)
        ? Math.min(Math.max(patch.durationBeats, 0.25), TOTAL_LOOP_BEATS)
        : n.durationBeats;
    const nextMidi =
      patch.midiNote !== undefined && Number.isFinite(patch.midiNote)
        ? Math.min(Math.max(Math.round(patch.midiNote), 0), 127)
        : n.midiNote;
    return {
      ...n,
      startBeat: nextStart,
      durationBeats: nextDur,
      midiNote: nextMidi,
    };
  });

  return setMemberPart(project, member, nextNotes, layersForMember(project, member));
}

export function quantizeNotesToGrid(
  notes: NoteEvent[],
  gridBeats: number
): NoteEvent[] {
  if (!Number.isFinite(gridBeats) || gridBeats <= 0) return notes;
  return notes.map((n) => ({
    ...n,
    startBeat: wrappedBeat(Math.round(n.startBeat / gridBeats) * gridBeats),
    durationBeats: Math.max(0.125, n.durationBeats),
  }));
}

/** Creates an empty Section A/B snapshot. */
export function createEmptySectionData(): SongSectionData {
  return {
    drumPattern: createEmptyDrumPattern(),
    drumPattern16: createEmptyDrumPattern16(),
    bassNotes: [],
    synthNotes: [],
    bassLayers: [],
    synthLayers: [],
  };
}

/** Captures the currently active top-level tracks of `project` as a SongSectionData snapshot. */
export function snapshotActiveSection(project: SongProject): SongSectionData {
  return {
    drumPattern: cloneDrumPattern(project.drumPattern),
    drumPattern16: project.drumPattern16
      ? cloneDrumPattern16(project.drumPattern16)
      : expandDrum8To16(project.drumPattern),
    bassNotes: project.bassNotes.map((n) => ({ ...n })),
    synthNotes: project.synthNotes.map((n) => ({ ...n })),
    bassLayers: project.bassLayers.map((l) => ({ ...l })),
    synthLayers: project.synthLayers.map((l) => ({ ...l })),
  };
}

export function sectionHasContent(
  section: SongSectionData | null | undefined
): boolean {
  if (!section) return false;
  if (!isDrumPatternEmpty(section.drumPattern)) return true;
  if (section.drumPattern16 && !isDrumPatternEmpty(section.drumPattern16)) {
    return true;
  }
  return section.bassNotes.length > 0 || section.synthNotes.length > 0;
}

/** Returns the live SongSectionData for either Section A or Section B. */
export function getSectionData(
  project: SongProject,
  sectionId: SongSectionId
): SongSectionData {
  const active: SongSectionId = project.activeSection === 'B' ? 'B' : 'A';
  if (sectionId === active) {
    return snapshotActiveSection(project);
  }
  const stored = sectionId === 'A' ? project.sectionA : project.sectionB;
  return stored ?? createEmptySectionData();
}

export function hasSectionBContent(project: SongProject): boolean {
  return sectionHasContent(getSectionData(project, 'B'));
}

/**
 * Switches between Song Section A (Verse) and Section B (Chorus/Breakdown),
 * preserving the outgoing section and loading the target section into the top-level tracks
 * so every deck and editor naturally edits the active section.
 */
export function switchSongSection(
  project: SongProject,
  target: SongSectionId,
  options?: { copyCurrentIfEmpty?: boolean }
): SongProject {
  const current: SongSectionId = project.activeSection === 'B' ? 'B' : 'A';
  if (current === target) return project;

  const outgoing = snapshotActiveSection(project);
  const existingTarget = target === 'A' ? project.sectionA : project.sectionB;
  const incoming =
    existingTarget && (sectionHasContent(existingTarget) || !options?.copyCurrentIfEmpty)
      ? existingTarget
      : options?.copyCurrentIfEmpty
        ? snapshotActiveSection(project)
        : existingTarget ?? createEmptySectionData();

  return {
    ...project,
    activeSection: target,
    drumPattern: cloneDrumPattern(incoming.drumPattern),
    drumPattern16: incoming.drumPattern16
      ? cloneDrumPattern16(incoming.drumPattern16)
      : expandDrum8To16(incoming.drumPattern),
    bassNotes: incoming.bassNotes.map((n) => ({ ...n })),
    synthNotes: incoming.synthNotes.map((n) => ({ ...n })),
    bassLayers: incoming.bassLayers.map((l) => ({ ...l })),
    synthLayers: incoming.synthLayers.map((l) => ({ ...l })),
    sectionA: current === 'A' ? outgoing : project.sectionA ?? incoming,
    sectionB: current === 'B' ? outgoing : project.sectionB ?? incoming,
    updatedAt: new Date().toISOString(),
  };
}

/** Copies the active section's groove into Section B and switches to Section B. */
export function duplicateSectionAToB(project: SongProject): SongProject {
  const sourceA = getSectionData(project, 'A');
  const clonedB: SongSectionData = {
    drumPattern: cloneDrumPattern(sourceA.drumPattern),
    drumPattern16: sourceA.drumPattern16
      ? cloneDrumPattern16(sourceA.drumPattern16)
      : expandDrum8To16(sourceA.drumPattern),
    bassNotes: sourceA.bassNotes.map((n) => ({ ...n, id: generateId() })),
    synthNotes: sourceA.synthNotes.map((n) => ({ ...n, id: generateId() })),
    bassLayers: sourceA.bassLayers.map((l) => ({ ...l })),
    synthLayers: sourceA.synthLayers.map((l) => ({ ...l })),
  };
  return {
    ...project,
    activeSection: 'B',
    drumPattern: cloneDrumPattern(clonedB.drumPattern),
    drumPattern16: cloneDrumPattern16(clonedB.drumPattern16!),
    bassNotes: clonedB.bassNotes,
    synthNotes: clonedB.synthNotes,
    bassLayers: clonedB.bassLayers,
    synthLayers: clonedB.synthLayers,
    sectionA: sourceA,
    sectionB: clonedB,
    sectionPlayback: 'chainAB',
    updatedAt: new Date().toISOString(),
  };
}
