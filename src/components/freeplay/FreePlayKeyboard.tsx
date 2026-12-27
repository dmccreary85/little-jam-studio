import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  keyboardNotes,
  noteName,
  noteNameWithOctave,
  sparkleColorHex,
} from '../../core/freePlayTheory';
import { MusicalPalette } from '../../core/theme';
import type {
  BandVibe,
  FloatingNoteSparkle,
  FreePlayInputSource,
  FreePlayKeySpan,
  FreePlayMode,
} from '../../core/types';

export interface FreePlayKeyboardProps {
  vibe: BandVibe;
  baseMidi: number;
  keySpan: FreePlayKeySpan;
  playMode: FreePlayMode;
  activeNotes: ReadonlySet<number>;
  loopPlaybackNotes: ReadonlySet<number>;
  sparkles: readonly FloatingNoteSparkle[];
  liveBadgeText: string;
  liveChordName: string | null;
  onNoteOn: (midiNote: number, velocity: number, source: FreePlayInputSource) => void;
  onNoteOff: (midiNote: number, source: FreePlayInputSource) => void;
}

/** Desktop keyboard mapping: A W S E D F T G Y H U J K (+ O L P ; for 2-octave reach). */
const KEY_CODE_TO_SEMITONE: Readonly<Record<string, number>> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
};

const SEMITONE_TO_KEY_LABEL: Readonly<Record<number, string>> = {
  0: 'A',
  1: 'W',
  2: 'S',
  3: 'E',
  4: 'D',
  5: 'F',
  6: 'T',
  7: 'G',
  8: 'Y',
  9: 'H',
  10: 'U',
  11: 'J',
  12: 'K',
  13: 'O',
  14: 'L',
  15: 'P',
  16: ';',
};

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

export function FreePlayKeyboard({
  vibe,
  baseMidi,
  keySpan,
  playMode,
  activeNotes,
  loopPlaybackNotes,
  sparkles,
  liveBadgeText,
  liveChordName,
  onNoteOn,
  onNoteOff,
}: FreePlayKeyboardProps) {
  const layout = useMemo(
    () => keyboardNotes(baseMidi, keySpan),
    [baseMidi, keySpan]
  );

  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const pointerToNoteRef = useRef<Map<number, number>>(new Map());
  const notePointerCountsRef = useRef<Map<number, number>>(new Map());
  const computerCodeToNoteRef = useRef<Map<string, number>>(new Map());
  const focusedKeyHeldRef = useRef<Set<number>>(new Set());

  const onNoteOnRef = useRef(onNoteOn);
  const onNoteOffRef = useRef(onNoteOff);
  onNoteOnRef.current = onNoteOn;
  onNoteOffRef.current = onNoteOff;

  const whiteCount = Math.max(1, layout.white.length);
  const blackWidthPercent = (0.62 / whiteCount) * 100;

  /** Press a touch/pointer key with per-note reference counting for safe multi-touch. */
  const pressPointerNote = useCallback((pointerId: number, midiNote: number) => {
    const prev = pointerToNoteRef.current.get(pointerId);
    if (prev === midiNote) return;

    if (prev !== undefined) {
      const prevCount = (notePointerCountsRef.current.get(prev) ?? 1) - 1;
      if (prevCount <= 0) {
        notePointerCountsRef.current.delete(prev);
        onNoteOffRef.current(prev, 'onScreen');
      } else {
        notePointerCountsRef.current.set(prev, prevCount);
      }
    }

    pointerToNoteRef.current.set(pointerId, midiNote);
    const nextCount = (notePointerCountsRef.current.get(midiNote) ?? 0) + 1;
    notePointerCountsRef.current.set(midiNote, nextCount);
    if (nextCount === 1) {
      onNoteOnRef.current(midiNote, 108, 'onScreen');
    }
  }, []);

  const releasePointer = useCallback((pointerId: number) => {
    const prev = pointerToNoteRef.current.get(pointerId);
    if (prev === undefined) return;
    pointerToNoteRef.current.delete(pointerId);

    const nextCount = (notePointerCountsRef.current.get(prev) ?? 1) - 1;
    if (nextCount <= 0) {
      notePointerCountsRef.current.delete(prev);
      onNoteOffRef.current(prev, 'onScreen');
    } else {
      notePointerCountsRef.current.set(prev, nextCount);
    }
  }, []);

  const releaseAllPointers = useCallback(() => {
    const activeNotesList = Array.from(notePointerCountsRef.current.keys());
    pointerToNoteRef.current.clear();
    notePointerCountsRef.current.clear();
    for (const midi of activeNotesList) {
      onNoteOffRef.current(midi, 'onScreen');
    }

    const focusedHeld = Array.from(focusedKeyHeldRef.current);
    focusedKeyHeldRef.current.clear();
    for (const midi of focusedHeld) {
      onNoteOffRef.current(midi, 'computerKeyboard');
    }
  }, []);

  const handleKeyActivateDown = useCallback(
    (midi: number, e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || focusedKeyHeldRef.current.has(midi)) return;
      focusedKeyHeldRef.current.add(midi);
      onNoteOnRef.current(midi, 108, 'computerKeyboard');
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
      onNoteOffRef.current(midi, 'computerKeyboard');
    },
    []
  );

  const handleKeyBlur = useCallback((midi: number) => {
    if (!focusedKeyHeldRef.current.has(midi)) return;
    focusedKeyHeldRef.current.delete(midi);
    onNoteOffRef.current(midi, 'computerKeyboard');
  }, []);

  /** Deterministic geometric hit-test so multi-touch and finger slides feel instant. */
  const hitTestNoteAtPoint = useCallback(
    (clientX: number, clientY: number): number | null => {
      const el = surfaceRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const relX = (clientX - rect.left) / rect.width;
      const relY = (clientY - rect.top) / rect.height;
      if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;

      // Check black keys first since they sit over the top 58% of the keyboard
      if (relY <= 0.59) {
        const halfBlack = (0.62 / whiteCount) * 0.5;
        for (const slot of layout.blackSlots) {
          const center = (slot.gapIndex + 1) / whiteCount;
          if (relX >= center - halfBlack && relX <= center + halfBlack) {
            return slot.midiNote;
          }
        }
      }

      const whiteIdx = Math.min(
        whiteCount - 1,
        Math.max(0, Math.floor(relX * whiteCount))
      );
      return layout.white[whiteIdx] ?? null;
    },
    [layout, whiteCount]
  );

  const handleSurfacePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in tests may not support capture
      }

      // Prefer exact geometry, falling back to data-midi-note for synthetic DOM clicks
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

  const handleSurfacePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!pointerToNoteRef.current.has(e.pointerId)) return;
      const midi = hitTestNoteAtPoint(e.clientX, e.clientY);
      if (midi !== null) {
        pressPointerNote(e.pointerId, midi);
      }
    },
    [hitTestNoteAtPoint, pressPointerNote]
  );

  const handleSurfacePointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      releasePointer(e.pointerId);
    },
    [releasePointer]
  );

  // Release pointers cleanly if baseMidi or span changes while touching
  useEffect(() => {
    releaseAllPointers();
  }, [baseMidi, keySpan, releaseAllPointers]);

  // Desktop computer keyboard mapping (A W S E D F T G Y H U J K + upper extras)
  useEffect(() => {
    const maxSemitone = keySpan === 'oneOctave' ? 12 : 16;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      const semitone = KEY_CODE_TO_SEMITONE[e.code];
      if (semitone === undefined || semitone > maxSemitone) return;
      if (computerCodeToNoteRef.current.has(e.code)) return;

      e.preventDefault();
      const midiNote = Math.min(127, Math.max(0, baseMidi + semitone));
      computerCodeToNoteRef.current.set(e.code, midiNote);
      onNoteOnRef.current(midiNote, 104, 'computerKeyboard');
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const midiNote = computerCodeToNoteRef.current.get(e.code);
      if (midiNote === undefined) return;
      computerCodeToNoteRef.current.delete(e.code);
      onNoteOffRef.current(midiNote, 'computerKeyboard');
    };

    const releaseAllComputerKeys = () => {
      const held = Array.from(computerCodeToNoteRef.current.values());
      computerCodeToNoteRef.current.clear();
      for (const midi of held) {
        onNoteOffRef.current(midi, 'computerKeyboard');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseAllComputerKeys);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseAllComputerKeys);
      releaseAllComputerKeys();
    };
  }, [baseMidi, keySpan]);

  const maxSemitone = keySpan === 'oneOctave' ? 12 : 16;

  return (
    <div className="fp-card fp-stage-card">
      {/* Animated Sparkle Stage */}
      <div className="fp-sparkle-sky" aria-live="polite">
        <div className="fp-stage-badges">
          <span className="fp-live-badge">{liveBadgeText}</span>
          {playMode === 'autoChord' && liveChordName && (
            <span className="fp-live-badge fp-chord-badge" data-testid="freeplay-chord-badge">
              🌈 {liveChordName}
            </span>
          )}
          {playMode === 'rainbowArp' && (
            <span className="fp-live-badge fp-chord-badge">
              ✨ Hold keys for Rainbow Arp!
            </span>
          )}
        </div>

        <span className="fp-keys-tip">⌨️ Keys: A–K</span>

        <div className="fp-sparkles-layer" aria-hidden="true">
          {sparkles.map((sp) => (
            <span
              key={sp.id}
              className={`fp-sparkle${sp.isEcho ? ' is-echo' : ''}`}
              style={
                {
                  left: `${(sp.normalizedX * 100).toFixed(2)}%`,
                  color: sp.colorHex,
                  '--drift-x': `${sp.driftX}px`,
                } as CSSProperties
              }
            >
              {sp.symbol}
            </span>
          ))}
        </div>
      </div>

      {/* Multi-Touch Rainbow Keyboard */}
      <div className="fp-keyboard-shell">
        <div
          ref={surfaceRef}
          className="fp-keys-surface"
          role="group"
          aria-label="Free Play Rainbow Keyboard"
          onPointerDown={handleSurfacePointerDown}
          onPointerMove={handleSurfacePointerMove}
          onPointerUp={handleSurfacePointerEnd}
          onPointerCancel={handleSurfacePointerEnd}
          onLostPointerCapture={handleSurfacePointerEnd}
          onContextMenu={(e) => e.preventDefault()}
        >
          {layout.white.map((midi) => {
            const isActive = activeNotes.has(midi);
            const isLoopActive = loopPlaybackNotes.has(midi);
            const semitoneOffset = midi - baseMidi;
            const kbdHint =
              semitoneOffset >= 0 && semitoneOffset <= maxSemitone
                ? SEMITONE_TO_KEY_LABEL[semitoneOffset]
                : undefined;
            const color = MusicalPalette.color(midi);
            const isC = midi % 12 === 0;

            return (
              <div
                key={midi}
                role="button"
                tabIndex={0}
                data-midi-note={midi}
                className={`fp-white-key${isActive ? ' is-active' : ''}${
                  isLoopActive ? ' is-loop-active' : ''
                }`}
                style={{ '--key-color': color } as CSSProperties}
                aria-label={noteNameWithOctave(midi)}
                onKeyDown={(e) => handleKeyActivateDown(midi, e)}
                onKeyUp={(e) => handleKeyActivateUp(midi, e)}
                onBlur={() => handleKeyBlur(midi)}
              >
                {kbdHint && <span className="fp-key-kbd">{kbdHint}</span>}
                <span className="fp-white-key-sticker" />
                <span className="fp-white-key-label">
                  {isC ? noteNameWithOctave(midi) : noteName(midi)}
                </span>
              </div>
            );
          })}

          {layout.blackSlots.map((slot) => {
            const isActive = activeNotes.has(slot.midiNote);
            const isLoopActive = loopPlaybackNotes.has(slot.midiNote);
            const semitoneOffset = slot.midiNote - baseMidi;
            const kbdHint =
              semitoneOffset >= 0 && semitoneOffset <= maxSemitone
                ? SEMITONE_TO_KEY_LABEL[semitoneOffset]
                : undefined;
            const leftPercent = ((slot.gapIndex + 1) / whiteCount) * 100;
            const color = sparkleColorHex(slot.midiNote, vibe);

            return (
              <div
                key={slot.midiNote}
                role="button"
                tabIndex={0}
                data-midi-note={slot.midiNote}
                className={`fp-black-key${isActive ? ' is-active' : ''}${
                  isLoopActive ? ' is-loop-active' : ''
                }`}
                style={
                  {
                    left: `${leftPercent.toFixed(4)}%`,
                    width: `${blackWidthPercent.toFixed(4)}%`,
                    '--key-color': color,
                  } as CSSProperties
                }
                aria-label={noteNameWithOctave(slot.midiNote)}
                onKeyDown={(e) => handleKeyActivateDown(slot.midiNote, e)}
                onKeyUp={(e) => handleKeyActivateUp(slot.midiNote, e)}
                onBlur={() => handleKeyBlur(slot.midiNote)}
              >
                {kbdHint && <span className="fp-key-kbd">{kbdHint}</span>}
                <span className="fp-black-key-label">
                  {noteName(slot.midiNote)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
