import { useEffect, useRef, useState } from 'react';
import { MusicalPalette, noteLetter } from '../../core/theme';

export interface PianoKeyboardProps {
  range: 'bass' | 'synth';
  externalActiveNotes?: Set<number>;
  onNoteOn: (midiNote: number) => void;
  onNoteOff: (midiNote: number) => void;
}

const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12] as const;
const WHITE_KBD_HINTS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'] as const;

interface BlackKeyDef {
  offset: number;
  boundaryIndex: number; // between white key (boundaryIndex - 1) and boundaryIndex
  kbdHint: string;
}

const BLACK_KEY_DEFS: readonly BlackKeyDef[] = [
  { offset: 1, boundaryIndex: 1, kbdHint: 'W' },
  { offset: 3, boundaryIndex: 2, kbdHint: 'E' },
  { offset: 6, boundaryIndex: 4, kbdHint: 'T' },
  { offset: 8, boundaryIndex: 5, kbdHint: 'Y' },
  { offset: 10, boundaryIndex: 6, kbdHint: 'U' },
];

export function PianoKeyboard({
  range,
  externalActiveNotes,
  onNoteOn,
  onNoteOff,
}: PianoKeyboardProps) {
  const baseMidi = range === 'bass' ? 36 : 60; // C2..C3 or C4..C5
  const pointerNotesRef = useRef<Map<number, number>>(new Map());
  const kbdNotesRef = useRef<Set<number>>(new Set());
  const [pressedNotes, setPressedNotes] = useState<Set<number>>(
    () => new Set()
  );

  const syncPressedSet = () => {
    const combined = new Set<number>(pointerNotesRef.current.values());
    for (const midi of kbdNotesRef.current) {
      combined.add(midi);
    }
    setPressedNotes(combined);
  };

  // Release any held pointer or keyboard notes if component unmounts or range changes
  useEffect(() => {
    const activePointers = pointerNotesRef.current;
    const activeKbd = kbdNotesRef.current;
    return () => {
      const released = new Set<number>([
        ...activePointers.values(),
        ...activeKbd,
      ]);
      for (const midi of released) {
        onNoteOff(midi);
      }
      activePointers.clear();
      activeKbd.clear();
    };
  }, [baseMidi, onNoteOff]);

  const handlePointerKeyDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    midi: number
  ) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported in test environments
    }

    const prev = pointerNotesRef.current.get(e.pointerId);
    if (prev === midi) return;
    if (prev !== undefined) {
      const stillHeld =
        Array.from(pointerNotesRef.current.entries()).some(
          ([id, m]) => id !== e.pointerId && m === prev
        ) || kbdNotesRef.current.has(prev);
      if (!stillHeld) {
        onNoteOff(prev);
      }
    }
    pointerNotesRef.current.set(e.pointerId, midi);
    onNoteOn(midi);
    syncPressedSet();
  };

  const handlePointerKeyUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const prev = pointerNotesRef.current.get(e.pointerId);
    if (prev === undefined) return;
    pointerNotesRef.current.delete(e.pointerId);
    const stillHeld =
      Array.from(pointerNotesRef.current.values()).includes(prev) ||
      kbdNotesRef.current.has(prev);
    if (!stillHeld) {
      onNoteOff(prev);
    }
    syncPressedSet();
  };

  const handleKeyboardDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    midi: number
  ) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.repeat || kbdNotesRef.current.has(midi)) return;
    kbdNotesRef.current.add(midi);
    onNoteOn(midi);
    syncPressedSet();
  };

  const releaseKeyboardNote = (midi: number) => {
    if (!kbdNotesRef.current.has(midi)) return;
    kbdNotesRef.current.delete(midi);
    const stillHeld = Array.from(pointerNotesRef.current.values()).includes(
      midi
    );
    if (!stillHeld) {
      onNoteOff(midi);
    }
    syncPressedSet();
  };

  const handleKeyboardUp = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    midi: number
  ) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    releaseKeyboardNote(midi);
  };

  const isLit = (midi: number) =>
    pressedNotes.has(midi) || Boolean(externalActiveNotes?.has(midi));

  return (
    <div className="piano-shell">
      <div
        className="piano-kb"
        role="group"
        aria-label={
          range === 'bass'
            ? 'Bass keyboard C2 to C3'
            : 'Synth keyboard C4 to C5'
        }
      >
        {WHITE_OFFSETS.map((offset, idx) => {
          const midi = baseMidi + offset;
          const color = MusicalPalette.color(midi);
          const pressed = isLit(midi);
          const label = noteLetter(midi);
          return (
            <button
              key={midi}
              type="button"
              className={`piano-white-key ${pressed ? 'is-pressed' : ''}`}
              style={{ ['--key-color' as string]: color }}
              onPointerDown={(e) => handlePointerKeyDown(e, midi)}
              onPointerUp={handlePointerKeyUp}
              onPointerCancel={handlePointerKeyUp}
              onLostPointerCapture={handlePointerKeyUp}
              onKeyDown={(e) => handleKeyboardDown(e, midi)}
              onKeyUp={(e) => handleKeyboardUp(e, midi)}
              onBlur={() => releaseKeyboardNote(midi)}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={`Play ${label}`}
            >
              <span className="piano-white-key__sticker">{label}</span>
              <span className="piano-white-key__kbd piano-key-kbd">
                {WHITE_KBD_HINTS[idx]}
              </span>
            </button>
          );
        })}

        <div className="piano-black-layer">
          {BLACK_KEY_DEFS.map((bk) => {
            const midi = baseMidi + bk.offset;
            const pressed = isLit(midi);
            const leftPercent =
              (bk.boundaryIndex / WHITE_OFFSETS.length) * 100;
            const widthPercent = (1 / WHITE_OFFSETS.length) * 62;
            const label = noteLetter(midi);
            return (
              <button
                key={midi}
                type="button"
                className={`piano-black-key ${pressed ? 'is-pressed' : ''}`}
                style={{
                  left: `${leftPercent}%`,
                  width: `${widthPercent}%`,
                }}
                onPointerDown={(e) => handlePointerKeyDown(e, midi)}
                onPointerUp={handlePointerKeyUp}
                onPointerCancel={handlePointerKeyUp}
                onLostPointerCapture={handlePointerKeyUp}
                onKeyDown={(e) => handleKeyboardDown(e, midi)}
                onKeyUp={(e) => handleKeyboardUp(e, midi)}
                onBlur={() => releaseKeyboardNote(midi)}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={`Play ${label}`}
              >
                <span className="piano-black-key__label">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
