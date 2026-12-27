import type { BandVibe, FreePlayKeySpan } from './types';

export const OCTAVE_SHIFT_MIN = -1;
export const OCTAVE_SHIFT_MAX = 1;
export const MIDI_MIN = 0;
export const MIDI_MAX = 127;

const PITCH_NAMES = [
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

const WHITE_OFFSETS_ONE_OCTAVE = [0, 2, 4, 5, 7, 9, 11] as const;
const BLACK_SLOT_OFFSETS_ONE_OCTAVE: ReadonlyArray<{
  semitone: number;
  gapOffset: number;
}> = [
  { semitone: 1, gapOffset: 0 }, // C#
  { semitone: 3, gapOffset: 1 }, // D#
  { semitone: 6, gapOffset: 3 }, // F#
  { semitone: 8, gapOffset: 4 }, // G#
  { semitone: 10, gapOffset: 5 }, // A#
];

export interface BlackKeySlot {
  midiNote: number;
  gapIndex: number;
}

export interface KeyboardLayout {
  white: number[];
  blackSlots: BlackKeySlot[];
}

/** Clamps an octave shift to `-1` (C3), `0` (C4), or `+1` (C5). */
export function clampedOctaveShift(shift: number): number {
  return Math.min(Math.max(Math.trunc(shift), OCTAVE_SHIFT_MIN), OCTAVE_SHIFT_MAX);
}

/** Starting C MIDI note for an octave shift (`-1` -> 48 / C3, `0` -> 60 / C4, `+1` -> 72 / C5). */
export function baseMidiNote(octaveShift: number): number {
  return 60 + clampedOctaveShift(octaveShift) * 12;
}

/** Shifts a MIDI note by `octaveShift` octaves, safely clamped inside `0..127`. */
export function shiftedNote(midiNote: number, octaveShift: number): number {
  const raw = Math.round(midiNote) + Math.trunc(octaveShift) * 12;
  return Math.min(Math.max(raw, MIDI_MIN), MIDI_MAX);
}

/** Shifts a MIDI note by an arbitrary semitone offset, safely clamped inside `0..127`. */
export function transposedNote(midiNote: number, semitones: number): number {
  const raw = Math.round(midiNote) + Math.trunc(semitones);
  return Math.min(Math.max(raw, MIDI_MIN), MIDI_MAX);
}

/**
 * Generates a cheerful diatonic triad in C major for any white key, or a bright major triad for black keys.
 * - C -> C-E-G, D -> D-F-A, E -> E-G-B, F -> F-A-C, G -> G-B-D, A -> A-C-E, B -> B-D-F.
 */
export function diatonicTriad(rootMidiNote: number): number[] {
  const root = Math.round(rootMidiNote);
  const pc = ((root % 12) + 12) % 12;
  let intervals: number[];
  switch (pc) {
    case 0:
      intervals = [0, 4, 7]; // C major
      break;
    case 2:
      intervals = [0, 3, 7]; // D minor
      break;
    case 4:
      intervals = [0, 3, 7]; // E minor
      break;
    case 5:
      intervals = [0, 4, 7]; // F major
      break;
    case 7:
      intervals = [0, 4, 7]; // G major
      break;
    case 9:
      intervals = [0, 3, 7]; // A minor
      break;
    case 11:
      intervals = [0, 3, 6]; // B diminished (all white keys)
      break;
    default:
      intervals = [0, 4, 7]; // Black keys -> cheerful major triad
      break;
  }

  return intervals
    .map((offset) => root + offset)
    .filter((candidate) => candidate >= MIDI_MIN && candidate <= MIDI_MAX);
}

/** Friendly chord name shown in the Free Play header badge when Auto-Chord is active. */
export function diatonicChordName(rootMidiNote: number): string {
  const pc = ((Math.round(rootMidiNote) % 12) + 12) % 12;
  switch (pc) {
    case 0:
      return 'C Major';
    case 2:
      return 'D Minor';
    case 4:
      return 'E Minor';
    case 5:
      return 'F Major';
    case 7:
      return 'G Major';
    case 9:
      return 'A Minor';
    case 11:
      return 'B Dim';
    default:
      return `${PITCH_NAMES[pc]} Major`;
  }
}

/**
 * Builds a joyful bouncing up-and-down arpeggio sequence for Rainbow Arp mode.
 * - Single held note: diatonic triad + octave up, bouncing `[root, 3rd, 5th, oct, 5th, 3rd]`.
 * - Multiple held notes: sorted held notes + top octave of lowest note, bouncing cleanly up and down.
 */
export function arpeggioPattern(heldNotes: number[]): number[] {
  const uniqueSorted = Array.from(new Set(heldNotes.map((n) => Math.round(n)))).sort(
    (a, b) => a - b
  );
  if (uniqueSorted.length === 0) return [];

  const first = uniqueSorted[0];
  let ascending: number[];

  if (uniqueSorted.length === 1) {
    ascending = diatonicTriad(first);
    const octaveUp = first + 12;
    if (octaveUp <= MIDI_MAX) {
      ascending.push(octaveUp);
    }
  } else {
    ascending = [...uniqueSorted];
    const octaveUp = first + 12;
    if (octaveUp <= MIDI_MAX && !ascending.includes(octaveUp)) {
      ascending.push(octaveUp);
    }
  }

  if (ascending.length <= 2) {
    return ascending;
  }
  const descending = ascending.slice(1, -1).reverse();
  return [...ascending, ...descending];
}

/** Returns the exact MIDI note for a given Rainbow Arp step index. */
export function arpeggioStepNote(
  heldNotes: number[],
  stepIndex: number
): number | null {
  const pattern = arpeggioPattern(heldNotes);
  if (pattern.length === 0) return null;
  const safeIndex =
    ((Math.trunc(stepIndex) % pattern.length) + pattern.length) % pattern.length;
  return pattern[safeIndex];
}

/**
 * Computes white key MIDI notes and black key `(midiNote, gapIndex)` slots
 * for 1-octave (8 white) or 2-octave (15 white) spans.
 */
export function keyboardNotes(
  baseMidi: number,
  span: FreePlayKeySpan
): KeyboardLayout {
  const octaves = span === 'oneOctave' ? 1 : 2;
  const base = Math.round(baseMidi);
  const white: number[] = [];
  const blackSlots: BlackKeySlot[] = [];

  for (let octave = 0; octave < octaves; octave++) {
    const octaveStart = base + octave * 12;
    const whiteIndexBase = octave * 7;
    for (const offset of WHITE_OFFSETS_ONE_OCTAVE) {
      const candidate = octaveStart + offset;
      if (candidate <= MIDI_MAX) {
        white.push(candidate);
      }
    }
    for (const slot of BLACK_SLOT_OFFSETS_ONE_OCTAVE) {
      const candidate = octaveStart + slot.semitone;
      if (candidate <= MIDI_MAX) {
        blackSlots.push({
          midiNote: candidate,
          gapIndex: whiteIndexBase + slot.gapOffset,
        });
      }
    }
  }

  // Top closing C (C5 for 1-octave C4, C6 for 2-octave C4)
  const closingC = base + octaves * 12;
  if (closingC <= MIDI_MAX) {
    white.push(closingC);
  }

  return { white, blackSlots };
}

/** Maps an incoming MIDI note (e.g. from mic pitch or octave-shifted input) onto a visible key. */
export function mappedVisibleNote(
  midiNote: number,
  baseMidi: number,
  span: FreePlayKeySpan
): number {
  const semitoneSpan = span === 'oneOctave' ? 12 : 24;
  const upper = Math.min(baseMidi + semitoneSpan, MIDI_MAX);
  const rounded = Math.round(midiNote);
  if (rounded >= baseMidi && rounded <= upper) {
    return rounded;
  }
  const pc = ((rounded % 12) + 12) % 12;
  if (pc === 0 && rounded > upper) {
    return upper;
  }
  const folded = baseMidi + pc;
  return Math.min(Math.max(folded, baseMidi), upper);
}

/** Normalized horizontal center (0..1) of a note across the visible keyboard so sparkles launch above the key. */
export function normalizedKeyCenterX(
  midiNote: number,
  baseMidi: number,
  span: FreePlayKeySpan
): number {
  const visible = mappedVisibleNote(midiNote, baseMidi, span);
  const layout = keyboardNotes(baseMidi, span);
  const whiteCount = Math.max(1, layout.white.length);

  const whiteIndex = layout.white.indexOf(visible);
  if (whiteIndex !== -1) {
    return (whiteIndex + 0.5) / whiteCount;
  }
  const blackSlot = layout.blackSlots.find((slot) => slot.midiNote === visible);
  if (blackSlot) {
    return (blackSlot.gapIndex + 1) / whiteCount;
  }
  return 0.5;
}

export function noteName(midiNote: number): string {
  const pc = ((Math.round(midiNote) % 12) + 12) % 12;
  return PITCH_NAMES[pc];
}

export function noteNameWithOctave(midiNote: number): string {
  const n = Math.round(midiNote);
  const octave = Math.floor(n / 12) - 1;
  return `${noteName(n)}${octave}`;
}

export function octaveBadgeLabel(octaveShift: number): string {
  return noteNameWithOctave(baseMidiNote(octaveShift));
}

export function rangeLabel(octaveShift: number, span: FreePlayKeySpan): string {
  const base = baseMidiNote(octaveShift);
  const semitoneSpan = span === 'oneOctave' ? 12 : 24;
  const top = Math.min(base + semitoneSpan, MIDI_MAX);
  return `${noteNameWithOctave(base)}–${noteNameWithOctave(top)}`;
}

export function sparkleColorHex(midiNote: number, vibe: BandVibe): string {
  const pc = ((Math.round(midiNote) % 12) + 12) % 12;
  if (vibe === 'showtime') {
    const showtimeColors = [
      '#FF595E',
      '#FF7555',
      '#FF924C',
      '#FFAE42',
      '#FFCA3A',
      '#34D399',
      '#2DD4BF',
      '#38BDF8',
      '#60A5FA',
      '#9B5DE5',
      '#A78BFA',
      '#FF66B3',
    ];
    return showtimeColors[pc] ?? '#FFCA3A';
  }
  const cozyColors = [
    '#E06D5D',
    '#E28056',
    '#E89852',
    '#E8AC4E',
    '#EBC356',
    '#58B584',
    '#52B2A2',
    '#5AA4D4',
    '#6E94CC',
    '#9B5DE5',
    '#9E82CC',
    '#FF66B3',
  ];
  return cozyColors[pc] ?? '#E09F5A';
}

export const FreePlayMusicTheory = {
  OCTAVE_SHIFT_MIN,
  OCTAVE_SHIFT_MAX,
  MIDI_MIN,
  MIDI_MAX,
  clampedOctaveShift,
  baseMidiNote,
  shiftedNote,
  transposedNote,
  diatonicTriad,
  diatonicChordName,
  arpeggioPattern,
  arpeggioStepNote,
  keyboardNotes,
  mappedVisibleNote,
  normalizedKeyCenterX,
  noteName,
  noteNameWithOctave,
  octaveBadgeLabel,
  rangeLabel,
  sparkleColorHex,
} as const;
