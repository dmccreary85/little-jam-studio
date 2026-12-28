import { useMemo } from 'react';
import { MusicalPalette } from '../../core/theme';
import type { BandVibe, PracticeSongNote } from '../../core/types';

export interface TrebleStaffStripProps {
  notes: readonly PracticeSongNote[];
  currentNoteIndex: number;
  completedNoteIds: ReadonlySet<number>;
  vibe: BandVibe;
  showNoteNames?: boolean;
}

interface StaffPitchInfo {
  /** Diatonic step relative to C4 = 0 (D4=1, E4=2, F4=3, G4=4, A4=5, B4=6, C5=7...). */
  diatonicStep: number;
  accidental: '♯' | '♭' | null;
  label: string;
}

/**
 * Maps pitch classes (0..11) to kid-friendly treble-staff spelling matching
 * our C4–C5 keyboard & classical repertoire (`C♯, E♭, F♯, A♭, B♭`).
 */
const PITCH_CLASS_STAFF_MAP: ReadonlyArray<{
  stepOffset: number;
  accidental: '♯' | '♭' | null;
  letter: string;
}> = [
  { stepOffset: 0, accidental: null, letter: 'C' },  // 0: C
  { stepOffset: 0, accidental: '♯', letter: 'C♯' },  // 1: C#
  { stepOffset: 1, accidental: null, letter: 'D' },  // 2: D
  { stepOffset: 2, accidental: '♭', letter: 'E♭' },  // 3: Eb
  { stepOffset: 2, accidental: null, letter: 'E' },  // 4: E
  { stepOffset: 3, accidental: null, letter: 'F' },  // 5: F
  { stepOffset: 3, accidental: '♯', letter: 'F♯' },  // 6: F#
  { stepOffset: 4, accidental: null, letter: 'G' },  // 7: G
  { stepOffset: 5, accidental: '♭', letter: 'A♭' },  // 8: Ab
  { stepOffset: 5, accidental: null, letter: 'A' },  // 9: A
  { stepOffset: 6, accidental: '♭', letter: 'B♭' },  // 10: Bb
  { stepOffset: 6, accidental: null, letter: 'B' },  // 11: B
];

const VISIBLE_SLOTS = 8;
const VIEWBOX_W = 640;
const VIEWBOX_H = 128;
const STEP_Y = 6;
/** Bottom staff line (E4, diatonicStep = 2). */
const LINE_1_Y = 82;
const STAFF_LEFT_X = 16;
const STAFF_RIGHT_X = 626;
const FIRST_NOTE_X = 108;
const NOTE_SPACING_X = 70;

const STAFF_LINE_STEPS = [2, 4, 6, 8, 10] as const; // E4, G4, B4, D5, F5

export function midiToStaffPitch(midiNote: number): StaffPitchInfo {
  const rounded = Math.round(midiNote);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const entry = PITCH_CLASS_STAFF_MAP[pc];
  const diatonicStep = (octave - 4) * 7 + entry.stepOffset;
  const label =
    rounded === 60 ? 'C4' : rounded === 72 ? 'C5' : entry.letter;

  return {
    diatonicStep,
    accidental: entry.accidental,
    label,
  };
}

function stepToY(diatonicStep: number): number {
  const clamped = Math.max(-2, Math.min(12, diatonicStep));
  return LINE_1_Y - (clamped - 2) * STEP_Y;
}

function ledgerLineStepsFor(diatonicStep: number): number[] {
  const steps: number[] = [];
  if (diatonicStep <= 0) {
    for (let s = 0; s >= Math.max(-2, diatonicStep); s -= 2) {
      steps.push(s);
    }
  } else if (diatonicStep >= 12) {
    for (let s = 12; s <= Math.min(12, diatonicStep); s += 2) {
      steps.push(s);
    }
  }
  return steps;
}

function isDottedDuration(durationBeats: number): boolean {
  return (
    Math.abs(durationBeats - 0.75) < 0.04 ||
    Math.abs(durationBeats - 1.5) < 0.04 ||
    Math.abs(durationBeats - 3.0) < 0.04
  );
}

/**
 * Clean, responsive SVG Treble Clef sheet-music strip displaying the current
 * note plus the next 7 upcoming notes in the song.
 */
export function TrebleStaffStrip({
  notes,
  currentNoteIndex,
  completedNoteIds,
  vibe,
  showNoteNames = true,
}: TrebleStaffStripProps) {
  const windowNotes = useMemo(() => {
    if (notes.length === 0) return [];
    const safeIdx = Math.max(0, Math.min(currentNoteIndex, notes.length - 1));
    const maxStart = Math.max(0, notes.length - VISIBLE_SLOTS);
    const startIdx = Math.min(safeIdx, maxStart);
    return notes.slice(startIdx, startIdx + VISIBLE_SLOTS);
  }, [currentNoteIndex, notes]);

  const activeNoteId =
    currentNoteIndex >= 0 && currentNoteIndex < notes.length
      ? notes[currentNoteIndex]?.id ?? null
      : null;

  const palette =
    vibe === 'cozyCraft'
      ? {
          ink: '#2D241E',
          line: 'rgba(45, 36, 30, 0.42)',
          clef: '#3B2D24',
          paper: '#FDF7EB',
          activeColumn: 'rgba(246, 200, 110, 0.34)',
          activeRing: '#E09F5A',
          doneTint: '#34A874',
          labelColor: '#4A3A2E',
        }
      : {
          ink: '#1E2338',
          line: 'rgba(30, 35, 56, 0.36)',
          clef: '#1E2338',
          paper: '#FFFDF7',
          activeColumn: 'rgba(253, 224, 71, 0.34)',
          activeRing: '#F59E0B',
          doneTint: '#10B981',
          labelColor: '#334155',
        };

  return (
    <div
      className="sc-staff-strip"
      data-vibe={vibe}
      aria-label="Treble clef sheet music strip"
    >
      <svg
        className="sc-staff-svg"
        viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
        role="img"
        aria-label="Treble clef notation for upcoming notes"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Crisp sheet-music paper background */}
        <rect
          x="0"
          y="0"
          width={VIEWBOX_W}
          height={VIEWBOX_H}
          rx="12"
          fill={palette.paper}
        />

        {/* Active note column highlight band */}
        {windowNotes.map((note, slotIdx) => {
          if (note.id !== activeNoteId) return null;
          const x = FIRST_NOTE_X + slotIdx * NOTE_SPACING_X;
          return (
            <rect
              key={`active-col-${note.id}`}
              x={x - 24}
              y={10}
              width={48}
              height={VIEWBOX_H - 20}
              rx={10}
              fill={palette.activeColumn}
            />
          );
        })}

        {/* 5 Horizontal Treble Staff Lines: E4, G4, B4, D5, F5 */}
        {STAFF_LINE_STEPS.map((step) => {
          const y = stepToY(step);
          return (
            <line
              key={step}
              x1={STAFF_LEFT_X}
              y1={y}
              x2={STAFF_RIGHT_X}
              y2={y}
              stroke={palette.line}
              strokeWidth={1.35}
            />
          );
        })}

        {/* Left & Right Barlines */}
        <line
          x1={STAFF_LEFT_X}
          y1={stepToY(10)}
          x2={STAFF_LEFT_X}
          y2={stepToY(2)}
          stroke={palette.ink}
          strokeWidth={2.2}
        />
        <line
          x1={STAFF_RIGHT_X - 5}
          y1={stepToY(10)}
          x2={STAFF_RIGHT_X - 5}
          y2={stepToY(2)}
          stroke={palette.line}
          strokeWidth={1.2}
        />
        <line
          x1={STAFF_RIGHT_X}
          y1={stepToY(10)}
          x2={STAFF_RIGHT_X}
          y2={stepToY(2)}
          stroke={palette.ink}
          strokeWidth={2.4}
        />

        {/* Custom Engraved Vector Treble Clef (centered on G4 line y=70) */}
        <g
          className="sc-staff-clef"
          transform="translate(24, 16)"
          aria-hidden="true"
        >
          {/* Main G-clef curl & spine */}
          <path
            d="M21.5 76.5 C16.5 79.5 10.5 76.5 10.5 71.2 C10.5 67.2 14 64.5 17.5 65.5 C20 66.2 21.2 69 19.6 71.3 C18.2 73.2 15.5 73 14.8 71.4 M19.5 75.8 C23.2 74 25.5 69.8 25.2 64.8 L19.6 10.2 C19.1 5.2 21.6 1.5 24.4 2.4 C27.2 3.3 28.4 9.2 26.2 15.5 C23.6 23 11 33 10.5 46.8 C10.1 57.5 17.6 63.6 25.5 62.6 C32.6 61.7 36.8 55.2 35.6 48.2 C34.5 41.8 28.6 38.4 23 39.8 C17.8 41.1 15.4 46.4 17.4 51.2 C18.8 54.6 22.4 56 25.2 54.8"
            fill="none"
            stroke={palette.clef}
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={16.2} cy={70.8} r={2.8} fill={palette.clef} />
          {/* Hidden accessible glyph fallback */}
          <text x="0" y="0" fontSize="1" opacity="0">
            𝄞
          </text>
        </g>

        {/* Up to 8 Notes (Current + Next 7 Upcoming) */}
        {windowNotes.map((note, slotIdx) => {
          const x = FIRST_NOTE_X + slotIdx * NOTE_SPACING_X;
          const pitch = midiToStaffPitch(note.midiNote);
          const y = stepToY(pitch.diatonicStep);
          const color = MusicalPalette.color(note.midiNote);
          const isCurrent = note.id === activeNoteId;
          const isDone = completedNoteIds.has(note.id);
          const isWhole = note.durationBeats >= 3.75;
          const isHollow = note.durationBeats >= 1.95;
          const isEighth = note.durationBeats <= 0.55;
          const isDotted = isDottedDuration(note.durationBeats);
          // Stems up for C4–A4 (step < 6), down for B4–C5 (step >= 6)
          const stemDown = pitch.diatonicStep >= 6;
          const ledgerSteps = ledgerLineStepsFor(pitch.diatonicStep);

          const noteColor = isDone ? palette.doneTint : color;
          const stemX = stemDown ? x - 6.6 : x + 6.6;
          const stemY2 = stemDown ? y + 27 : y - 27;

          return (
            <g
              key={note.id}
              data-staff-note-id={note.id}
              data-staff-active={isCurrent ? 'true' : undefined}
              data-staff-done={isDone ? 'true' : undefined}
              opacity={isDone ? 0.65 : 1}
            >
              {/* Ledger lines (e.g. Middle C4 below bottom staff line) */}
              {ledgerSteps.map((lStep) => {
                const ly = stepToY(lStep);
                return (
                  <line
                    key={lStep}
                    x1={x - 13}
                    y1={ly}
                    x2={x + 13}
                    y2={ly}
                    stroke={palette.ink}
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Glowing highlight ring on the active current note */}
              {isCurrent && (
                <ellipse
                  cx={x}
                  cy={y}
                  rx={13}
                  ry={10.5}
                  fill="none"
                  stroke={palette.activeRing}
                  strokeWidth={2.6}
                  className="sc-staff-active-ring"
                />
              )}

              {/* Sharp / Flat Accidental Glyph */}
              {pitch.accidental && (
                <text
                  x={x - 16}
                  y={y + 4.5}
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="800"
                  fill={palette.ink}
                  className="sc-staff-accidental"
                >
                  {pitch.accidental}
                </text>
              )}

              {/* Note Stem (omitted for whole notes >= 4 beats) */}
              {!isWhole && (
                <line
                  x1={stemX}
                  y1={y}
                  x2={stemX}
                  y2={stemY2}
                  stroke={palette.ink}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              )}

              {/* Eighth-note flag */}
              {isEighth && !isWhole && (
                <path
                  d={
                    stemDown
                      ? `M ${stemX} ${stemY2} C ${stemX + 6} ${stemY2 - 4}, ${stemX + 10} ${stemY2 - 10}, ${stemX + 8} ${stemY2 - 16}`
                      : `M ${stemX} ${stemY2} C ${stemX + 6} ${stemY2 + 4}, ${stemX + 10} ${stemY2 + 10}, ${stemX + 8} ${stemY2 + 16}`
                  }
                  fill="none"
                  stroke={palette.ink}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              )}

              {/* Tilted Oval Notehead (hollow for half/whole notes >= 2 beats) */}
              <ellipse
                cx={x}
                cy={y}
                rx={7.4}
                ry={5.4}
                transform={`rotate(-18 ${x} ${y})`}
                fill={isHollow ? palette.paper : noteColor}
                stroke={isHollow ? noteColor : palette.ink}
                strokeWidth={isHollow ? 2.8 : 1.7}
              />

              {/* Subtle inner outline on hollow notes for crisp contrast */}
              {isHollow && (
                <ellipse
                  cx={x}
                  cy={y}
                  rx={8.4}
                  ry={6.3}
                  transform={`rotate(-18 ${x} ${y})`}
                  fill="none"
                  stroke={palette.ink}
                  strokeWidth={1.1}
                  opacity={0.75}
                />
              )}

              {/* Rhythm augmentation dot (e.g. dotted quarter / dotted half) */}
              {isDotted && (
                <circle
                  cx={x + 12.5}
                  cy={pitch.diatonicStep % 2 === 0 ? y - 3 : y}
                  r={2.2}
                  fill={palette.ink}
                />
              )}

              {/* Completed note tiny checkmark badge */}
              {isDone && (
                <g transform={`translate(${x + 11}, ${y - 10})`}>
                  <circle r={6} fill={palette.doneTint} stroke={palette.paper} strokeWidth={1.2} />
                  <path
                    d="M -2.8 0.2 L -0.7 2.3 L 3 -2.2"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={1.7}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              )}

              {/* Optional small note-name badge underneath */}
              {showNoteNames && (
                <g transform={`translate(${x}, 115)`}>
                  <rect
                    x={-16}
                    y={-10}
                    width={32}
                    height={16}
                    rx={8}
                    fill={isCurrent ? noteColor : 'rgba(30, 35, 56, 0.08)'}
                    stroke={isCurrent ? palette.ink : 'transparent'}
                    strokeWidth={1.3}
                  />
                  <text
                    x={0}
                    y={1.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill={
                      isCurrent
                        ? MusicalPalette.pitchClass(note.midiNote) === 4 && !isDone
                          ? palette.ink
                          : '#ffffff'
                        : palette.labelColor
                    }
                    className="sc-staff-note-label"
                  >
                    {pitch.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
