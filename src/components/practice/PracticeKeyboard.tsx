import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { keyboardNotes, noteNameWithOctave } from '../../core/freePlayTheory';
import { MusicalPalette } from '../../core/theme';
import type { BandVibe } from '../../core/types';

export interface PracticeKeyboardProps {
  vibe: BandVibe;
  activeNotes: ReadonlySet<number>;
  targetNotes: ReadonlySet<number>;
  fingerMap?: Readonly<Record<number, number>>;
  showFingerNumbers?: boolean;
  showTwoBlackKeysLandmark?: boolean;
  wobbleNote?: number | null;
  disabled?: boolean;
  enableComputerKeyboard?: boolean;
  onNoteOn: (
    midiNote: number,
    velocity: number,
    source: 'touch' | 'keyboard'
  ) => void;
  onNoteOff: (midiNote: number) => void;
}

const PRACTICE_BASE_MIDI = 60; // C4..C5
const PRACTICE_LAYOUT = keyboardNotes(PRACTICE_BASE_MIDI, 'oneOctave');
const WHITE_COUNT = PRACTICE_LAYOUT.white.length; // 8 white keys

const KEY_CODE_TO_MIDI: Readonly<Record<string, number>> = {
  KeyA: 60,
  KeyW: 61,
  KeyS: 62,
  KeyE: 63,
  KeyD: 64,
  KeyF: 65,
  KeyT: 66,
  KeyG: 67,
  KeyY: 68,
  KeyH: 69,
  KeyU: 70,
  KeyJ: 71,
  KeyK: 72,
};

const MIDI_TO_KBD_HINT: Readonly<Record<number, string>> = {
  60: 'A',
  61: 'W',
  62: 'S',
  63: 'E',
  64: 'D',
  65: 'F',
  66: 'T',
  67: 'G',
  68: 'Y',
  69: 'H',
  70: 'U',
  71: 'J',
  72: 'K',
};

function practiceKeyLabel(midiNote: number): string {
  switch (Math.round(midiNote)) {
    case 60:
      return 'C4';
    case 61:
      return 'C♯';
    case 63:
      return 'E♭';
    case 66:
      return 'F♯';
    case 68:
      return 'A♭';
    case 70:
      return 'B♭';
    case 72:
      return 'C5';
    default:
      return MusicalPalette.noteLetter(midiNote);
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function PracticeKeyboard({
  vibe,
  activeNotes,
  targetNotes,
  fingerMap,
  showFingerNumbers = true,
  showTwoBlackKeysLandmark = false,
  wobbleNote = null,
  disabled = false,
  enableComputerKeyboard = true,
  onNoteOn,
  onNoteOff,
}: PracticeKeyboardProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const pointerToNoteRef = useRef<Map<number, number>>(new Map());
  const notePointerCountsRef = useRef<Map<number, number>>(new Map());
  const computerCodeToMidiRef = useRef<Map<string, number>>(new Map());
  const focusedKeyHeldRef = useRef<Set<number>>(new Set());

  const onNoteOnRef = useRef(onNoteOn);
  const onNoteOffRef = useRef(onNoteOff);
  const disabledRef = useRef(disabled);
  onNoteOnRef.current = onNoteOn;
  onNoteOffRef.current = onNoteOff;
  disabledRef.current = disabled;

  const pressPointerNote = useCallback((pointerId: number, midiNote: number) => {
    if (disabledRef.current) return;
    const prev = pointerToNoteRef.current.get(pointerId);
    if (prev === midiNote) return;

    if (prev !== undefined) {
      const prevCount = (notePointerCountsRef.current.get(prev) ?? 1) - 1;
      if (prevCount <= 0) {
        notePointerCountsRef.current.delete(prev);
        onNoteOffRef.current(prev);
      } else {
        notePointerCountsRef.current.set(prev, prevCount);
      }
    }

    pointerToNoteRef.current.set(pointerId, midiNote);
    const nextCount = (notePointerCountsRef.current.get(midiNote) ?? 0) + 1;
    notePointerCountsRef.current.set(midiNote, nextCount);
    if (nextCount === 1) {
      onNoteOnRef.current(midiNote, 104, 'touch');
    }
  }, []);

  const releasePointer = useCallback((pointerId: number) => {
    const prev = pointerToNoteRef.current.get(pointerId);
    if (prev === undefined) return;
    pointerToNoteRef.current.delete(pointerId);

    const nextCount = (notePointerCountsRef.current.get(prev) ?? 1) - 1;
    if (nextCount <= 0) {
      notePointerCountsRef.current.delete(prev);
      onNoteOffRef.current(prev);
    } else {
      notePointerCountsRef.current.set(prev, nextCount);
    }
  }, []);

  const hitTestNoteAtPoint = useCallback(
    (clientX: number, clientY: number): number | null => {
      const el = surfaceRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const relX = (clientX - rect.left) / rect.width;
      const relY = (clientY - rect.top) / rect.height;
      if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;

      if (relY <= 0.59) {
        const halfBlack = (0.62 / WHITE_COUNT) * 0.5;
        for (const slot of PRACTICE_LAYOUT.blackSlots) {
          const center = (slot.gapIndex + 1) / WHITE_COUNT;
          if (relX >= center - halfBlack && relX <= center + halfBlack) {
            return slot.midiNote;
          }
        }
      }

      const whiteIdx = Math.min(
        WHITE_COUNT - 1,
        Math.max(0, Math.floor(relX * WHITE_COUNT))
      );
      return PRACTICE_LAYOUT.white[whiteIdx] ?? null;
    },
    []
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (disabledRef.current) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in tests may not support capture
      }

      let midi = hitTestNoteAtPoint(e.clientX, e.clientY);
      if (midi === null && e.target instanceof HTMLElement) {
        const keyEl = e.target.closest<HTMLElement>('[data-midi-note]');
        if (keyEl?.dataset.midiNote) {
          const parsed = Number.parseInt(keyEl.dataset.midiNote, 10);
          if (Number.isFinite(parsed)) midi = parsed;
        }
      }
      if (midi !== null) {
        pressPointerNote(e.pointerId, midi);
      }
    },
    [hitTestNoteAtPoint, pressPointerNote]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!pointerToNoteRef.current.has(e.pointerId)) return;
      const midi = hitTestNoteAtPoint(e.clientX, e.clientY);
      if (midi !== null) {
        pressPointerNote(e.pointerId, midi);
      }
    },
    [hitTestNoteAtPoint, pressPointerNote]
  );

  const handlePointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      releasePointer(e.pointerId);
    },
    [releasePointer]
  );

  const handleKeyActivateDown = useCallback(
    (midi: number, e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (disabledRef.current || e.repeat || focusedKeyHeldRef.current.has(midi)) {
        return;
      }
      focusedKeyHeldRef.current.add(midi);
      onNoteOnRef.current(midi, 102, 'keyboard');
    },
    []
  );

  const handleKeyActivateUp = useCallback(
    (midi: number, e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (!focusedKeyHeldRef.current.has(midi)) return;
      focusedKeyHeldRef.current.delete(midi);
      onNoteOffRef.current(midi);
    },
    []
  );

  const handleKeyBlur = useCallback((midi: number) => {
    if (!focusedKeyHeldRef.current.has(midi)) return;
    focusedKeyHeldRef.current.delete(midi);
    onNoteOffRef.current(midi);
  }, []);

  useEffect(() => {
    if (!disabled) return;
    const held = Array.from(focusedKeyHeldRef.current);
    focusedKeyHeldRef.current.clear();
    for (const midi of held) {
      onNoteOffRef.current(midi);
    }
  }, [disabled]);

  useEffect(() => {
    return () => {
      const held = Array.from(focusedKeyHeldRef.current);
      focusedKeyHeldRef.current.clear();
      for (const midi of held) {
        onNoteOffRef.current(midi);
      }
    };
  }, []);

  useEffect(() => {
    if (!enableComputerKeyboard) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current || e.repeat || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (isEditableTarget(e.target)) return;
      const midi = KEY_CODE_TO_MIDI[e.code];
      if (midi === undefined) return;
      if (computerCodeToMidiRef.current.has(e.code)) return;

      e.preventDefault();
      computerCodeToMidiRef.current.set(e.code, midi);
      onNoteOnRef.current(midi, 102, 'keyboard');
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const midi = computerCodeToMidiRef.current.get(e.code);
      if (midi === undefined) return;
      computerCodeToMidiRef.current.delete(e.code);
      onNoteOffRef.current(midi);
    };

    const releaseAllComputer = () => {
      const held = Array.from(computerCodeToMidiRef.current.values());
      computerCodeToMidiRef.current.clear();
      for (const midi of held) {
        onNoteOffRef.current(midi);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseAllComputer);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseAllComputer);
      releaseAllComputer();
    };
  }, [enableComputerKeyboard]);

  return (
    <div className="pk-wrap" data-vibe={vibe}>
      {showTwoBlackKeysLandmark && (
        <div className="pk-landmark-bar" aria-label="Two black keys landmark">
          <span className="pk-c-arrow">⬇ Red C</span>
          <span className="pk-twins-callout">👯 2 Black Twins!</span>
        </div>
      )}

      <div
        ref={surfaceRef}
        className={`pk-surface${disabled ? ' is-disabled' : ''}`}
        role="group"
        aria-label="Practice Rainbow Keyboard C4 to C5"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        {PRACTICE_LAYOUT.white.map((midi) => {
          const isActive = activeNotes.has(midi);
          const isTarget = targetNotes.has(midi);
          const isWobble = wobbleNote === midi;
          const finger = showFingerNumbers ? fingerMap?.[midi] : undefined;
          const color = MusicalPalette.color(midi);

          return (
            <div
              key={midi}
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-disabled={disabled || undefined}
              data-midi-note={midi}
              className={`pk-white-key${isTarget ? ' is-target' : ''}${
                isActive ? ' is-active' : ''
              }${isWobble ? ' is-wobble' : ''}`}
              style={{ '--key-color': color } as CSSProperties}
              aria-label={noteNameWithOctave(midi)}
              onKeyDown={(e) => handleKeyActivateDown(midi, e)}
              onKeyUp={(e) => handleKeyActivateUp(midi, e)}
              onBlur={() => handleKeyBlur(midi)}
            >
              {finger !== undefined && (
                <span className="pk-finger-badge" title={`Finger ${finger}`}>
                  {finger}
                </span>
              )}
              <span className="pk-kbd-hint">{MIDI_TO_KBD_HINT[midi]}</span>
              <span className="pk-sticker" />
              <span className="pk-letter">{practiceKeyLabel(midi)}</span>
            </div>
          );
        })}

        {PRACTICE_LAYOUT.blackSlots.map((slot) => {
          const midi = slot.midiNote;
          const isActive = activeNotes.has(midi);
          const isTarget = targetNotes.has(midi);
          const isWobble = wobbleNote === midi;
          const isLandmarkTwin =
            showTwoBlackKeysLandmark && (midi === 61 || midi === 63);
          const finger = showFingerNumbers ? fingerMap?.[midi] : undefined;
          const color = MusicalPalette.color(midi);
          const leftPercent = ((slot.gapIndex + 1) / WHITE_COUNT) * 100;

          return (
            <div
              key={midi}
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-disabled={disabled || undefined}
              data-midi-note={midi}
              className={`pk-black-key${isLandmarkTwin ? ' is-landmark' : ''}${
                isTarget ? ' is-target' : ''
              }${isActive ? ' is-active' : ''}${isWobble ? ' is-wobble' : ''}`}
              style={
                {
                  left: `${leftPercent.toFixed(4)}%`,
                  '--key-color': color,
                } as CSSProperties
              }
              aria-label={noteNameWithOctave(midi)}
              onKeyDown={(e) => handleKeyActivateDown(midi, e)}
              onKeyUp={(e) => handleKeyActivateUp(midi, e)}
              onBlur={() => handleKeyBlur(midi)}
            >
              {finger !== undefined && (
                <span className="pk-finger-badge">{finger}</span>
              )}
              <span className="pk-black-letter">{practiceKeyLabel(midi)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
