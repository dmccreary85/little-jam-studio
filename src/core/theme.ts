import type { BandVibe } from './types';

// MARK: - Studio Visual Palette & Vibe Tokens (Showtime & Cozy Craft)

export interface StudioPalette {
  ink: string;
  studioBackgroundTop: string;
  studioBackgroundBottom: string;
  stageBackdropTop: string;
  stageBackdropBottom: string;
  stageFloorTop: string;
  stageFloorBottom: string;
  cardSurface: string;
  cardSecondary: string;
  primaryText: string;
  secondaryText: string;
  accent: string;
  secondaryAccent: string;
  spotlightPrimary: string;
  spotlightSecondary: string;
  borderWidth: number;
}

export const STUDIO_PALETTES: Record<BandVibe, StudioPalette> = {
  showtime: {
    ink: '#1E2338',
    studioBackgroundTop: '#161B38',
    studioBackgroundBottom: '#231B4B',
    stageBackdropTop: '#111633',
    stageBackdropBottom: '#3A1C71',
    stageFloorTop: '#582F68',
    stageFloorBottom: '#28173F',
    cardSurface: '#FFFDF7',
    cardSecondary: '#F4F1FF',
    primaryText: '#1E2338',
    secondaryText: '#535A7A',
    accent: '#FF5E7E',
    secondaryAccent: '#FFCA3A',
    spotlightPrimary: '#FFE066',
    spotlightSecondary: '#38BDF8',
    borderWidth: 2.5,
  },
  cozyCraft: {
    ink: '#2D241E',
    studioBackgroundTop: '#F9F1E1',
    studioBackgroundBottom: '#EFE2CB',
    stageBackdropTop: '#FDF8EF',
    stageBackdropBottom: '#F3E5CE',
    stageFloorTop: '#DDB888',
    stageFloorBottom: '#C79B68',
    cardSurface: '#FFFDF8',
    cardSecondary: '#F7EFE0',
    primaryText: '#2D241E',
    secondaryText: '#6B5A4E',
    accent: '#E09F5A',
    secondaryAccent: '#6DA383',
    spotlightPrimary: '#FDE68A',
    spotlightSecondary: '#FDBA74',
    borderWidth: 2.5,
  },
};

export function getStudioPalette(vibe: BandVibe): StudioPalette {
  return STUDIO_PALETTES[vibe];
}

// MARK: - Practice Hub Palette Tokens

export interface PracticePalette {
  backgroundGradient: [string, string, string];
  panelFill: string;
  panelStroke: string;
  laneBackground: string;
  primaryText: string;
  secondaryText: string;
  accent: string;
  positiveAccent: string;
  highlightGlow: string;
  whiteKeyFill: string;
}

export const PRACTICE_PALETTES: Record<BandVibe, PracticePalette> = {
  showtime: {
    backgroundGradient: ['#141136', '#272063', '#1B1648'],
    panelFill: 'rgba(34, 29, 82, 0.86)',
    panelStroke: 'rgba(255, 255, 255, 0.18)',
    laneBackground: 'rgba(15, 12, 41, 0.82)',
    primaryText: '#FFFFFF',
    secondaryText: 'rgba(255, 255, 255, 0.76)',
    accent: '#FF6B6B',
    positiveAccent: '#34D399',
    highlightGlow: '#FDE047',
    whiteKeyFill: '#FDFEFF',
  },
  cozyCraft: {
    backgroundGradient: ['#2E231E', '#4A372B', '#382921'],
    panelFill: 'rgba(61, 45, 36, 0.88)',
    panelStroke: 'rgba(245, 215, 178, 0.22)',
    laneBackground: 'rgba(38, 27, 22, 0.85)',
    primaryText: '#FFF7EC',
    secondaryText: 'rgba(243, 222, 197, 0.82)',
    accent: '#E09F5A',
    positiveAccent: '#7BC999',
    highlightGlow: '#F6C86E',
    whiteKeyFill: '#FFF6E8',
  },
};

export function getPracticePalette(vibe: BandVibe): PracticePalette {
  return PRACTICE_PALETTES[vibe];
}

// MARK: - Rainbow Sticker Note Palette & Pitch Helpers

const PITCH_CLASS_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

/** Rainbow Sticker note colors (C..B) matching kids' Boomwhacker / keyboard stickers. */
export const RAINBOW_STICKER_COLORS: readonly string[] = [
  '#FF595E', // 0: C  - Coral Red
  '#3B3154', // 1: C# - Deep Plum
  '#FF924C', // 2: D  - Tangerine
  '#3B3154', // 3: D# - Deep Plum
  '#FFCA3A', // 4: E  - Sunny Yellow
  '#52B788', // 5: F  - Grass Green
  '#3B3154', // 6: F# - Deep Plum
  '#2196F3', // 7: G  - Sky Blue
  '#3B3154', // 8: G# - Deep Plum
  '#9B5DE5', // 9: A  - Royal Purple
  '#3B3154', // 10: A# - Deep Plum
  '#FF66B3', // 11: B - Bubblegum Pink
];

const PRACTICE_NOTE_COLORS: Record<BandVibe, readonly string[]> = {
  showtime: [
    '#FF595E', // C
    '#FF7555', // C#
    '#FF924C', // D
    '#FFAE42', // D#
    '#FFCA3A', // E
    '#34D399', // F
    '#2DD4BF', // F#
    '#38BDF8', // G
    '#60A5FA', // G#
    '#9B5DE5', // A - Royal Purple (unified across Studio, Free Play & Practice)
    '#A78BFA', // A# / Bb
    '#FF66B3', // B - Bubblegum Pink (unified across Studio, Free Play & Practice)
  ],
  cozyCraft: [
    '#E06D5D', // C
    '#E28056', // C#
    '#E89852', // D
    '#E8AC4E', // D#
    '#EBC356', // E
    '#58B584', // F
    '#52B2A2', // F#
    '#5AA4D4', // G
    '#6E94CC', // G#
    '#9B5DE5', // A - Royal Purple (unified across Studio, Free Play & Practice)
    '#9E82CC', // A# / Bb
    '#FF66B3', // B - Bubblegum Pink (unified across Studio, Free Play & Practice)
  ],
};

export function pitchClass(midiNote: number): number {
  const n = Math.round(midiNote);
  return ((n % 12) + 12) % 12;
}

export function noteLetter(midiNote: number): string {
  return PITCH_CLASS_NAMES[pitchClass(midiNote)];
}

export function noteNameWithOctave(midiNote: number): string {
  const n = Math.round(midiNote);
  const octave = Math.floor(n / 12) - 1;
  return `${noteLetter(n)}${octave}`;
}

export function isBlackKey(midiNote: number): boolean {
  const pc = pitchClass(midiNote);
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function midiToFreq(midiNote: number): number {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

export function freqToMidi(freqHz: number): number {
  if (!Number.isFinite(freqHz) || freqHz <= 0) return 60;
  return 69 + 12 * Math.log2(freqHz / 440);
}

export function noteMatches(
  played: number,
  target: number,
  octaveForgiving = true
): boolean {
  if (Math.round(played) === Math.round(target)) return true;
  if (!octaveForgiving) return false;
  return pitchClass(played) === pitchClass(target);
}

export function practiceNoteColor(midiNote: number, vibe: BandVibe): string {
  return PRACTICE_NOTE_COLORS[vibe][pitchClass(midiNote)];
}

export const MusicalPalette = {
  colors: RAINBOW_STICKER_COLORS,
  color(midiNote: number): string {
    return RAINBOW_STICKER_COLORS[pitchClass(midiNote)];
  },
  practiceColor(midiNote: number, vibe: BandVibe): string {
    return practiceNoteColor(midiNote, vibe);
  },
  noteLetter,
  noteNameWithOctave,
  isBlackKey,
  midiToFreq,
  freqToMidi,
  pitchClass,
  matches: noteMatches,
} as const;
