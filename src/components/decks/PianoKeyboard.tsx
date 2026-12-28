import { useEffect, useRef, useState } from 'react';
import {
  ALL_SCALES,
  DEFAULT_FX_SETTINGS,
  SCALE_DEFINITIONS,
  isMidiInScale,
  isScaleRoot,
} from '../../core/models';
import {
  MusicalPalette,
  noteLetter,
  noteNameWithOctave,
} from '../../core/theme';
import type {
  MasterFxSettings,
  RecordQuantizeMode,
  ScaleId,
} from '../../core/types';
import '../../styles/pro-decks.css';

export interface PianoKeyboardProps {
  range: 'bass' | 'synth';
  octaves?: 1 | 2;
  scale?: ScaleId;
  scaleLock?: boolean;
  externalActiveNotes?: Set<number>;
  onNoteOn: (midiNote: number) => void;
  onNoteOff: (midiNote: number) => void;
}

const WHITE_OFFSETS_1 = [0, 2, 4, 5, 7, 9, 11, 12] as const;
const WHITE_OFFSETS_2 = [
  0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24,
] as const;
const WHITE_KBD_HINTS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'] as const;

interface BlackKeyDef {
  offset: number;
  boundaryIndex: number; // between white key (boundaryIndex - 1) and boundaryIndex
  kbdHint?: string;
}

const BLACK_KEY_DEFS_1: readonly BlackKeyDef[] = [
  { offset: 1, boundaryIndex: 1, kbdHint: 'W' },
  { offset: 3, boundaryIndex: 2, kbdHint: 'E' },
  { offset: 6, boundaryIndex: 4, kbdHint: 'T' },
  { offset: 8, boundaryIndex: 5, kbdHint: 'Y' },
  { offset: 10, boundaryIndex: 6, kbdHint: 'U' },
];

const BLACK_KEY_DEFS_2: readonly BlackKeyDef[] = [
  { offset: 1, boundaryIndex: 1 },
  { offset: 3, boundaryIndex: 2 },
  { offset: 6, boundaryIndex: 4 },
  { offset: 8, boundaryIndex: 5 },
  { offset: 10, boundaryIndex: 6 },
  { offset: 13, boundaryIndex: 8 },
  { offset: 15, boundaryIndex: 9 },
  { offset: 18, boundaryIndex: 11 },
  { offset: 20, boundaryIndex: 12 },
  { offset: 22, boundaryIndex: 13 },
];

export function PianoKeyboard({
  range,
  octaves = 1,
  scale = 'free',
  scaleLock = false,
  externalActiveNotes,
  onNoteOn,
  onNoteOff,
}: PianoKeyboardProps) {
  const isTwoOct = octaves === 2;
  const hasScale = scale !== 'free';
  const effectiveLock = hasScale && Boolean(scaleLock);
  // 1-oct: Bass C2..C3 (36..48), Synth C4..C5 (60..72)
  // 2-oct: Bass C2..C4 (36..60), Synth C3..C5 (48..72)
  const baseMidi = range === 'bass' ? 36 : isTwoOct ? 48 : 60;
  const whiteOffsets = isTwoOct ? WHITE_OFFSETS_2 : WHITE_OFFSETS_1;
  const blackKeyDefs = isTwoOct ? BLACK_KEY_DEFS_2 : BLACK_KEY_DEFS_1;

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

  // Release any held pointer or keyboard notes if component unmounts or layout changes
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
  }, [baseMidi, octaves, onNoteOff]);

  const handlePointerKeyDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    midi: number,
    lockedOut: boolean
  ) => {
    if (lockedOut) return;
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
    midi: number,
    lockedOut: boolean
  ) => {
    if (lockedOut) return;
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

  const groupAriaLabel = isTwoOct
    ? range === 'bass'
      ? 'Bass keyboard C2 to C4'
      : 'Synth keyboard C3 to C5'
    : range === 'bass'
      ? 'Bass keyboard C2 to C3'
      : 'Synth keyboard C4 to C5';

  // Map desktop A..K keyboard hints to the exact MIDI octave StudioContext plays
  const kbdHintOffset = isTwoOct && range === 'synth' ? 7 : 0;

  return (
    <div className={`piano-shell ${isTwoOct ? 'piano-shell--2oct' : ''}`}>
      <div
        className={`piano-kb ${isTwoOct ? 'piano-kb--2oct' : ''}`}
        role="group"
        aria-label={groupAriaLabel}
      >
        {whiteOffsets.map((offset, idx) => {
          const midi = baseMidi + offset;
          const color = MusicalPalette.color(midi);
          const pressed = isLit(midi);
          const inScale = !hasScale || isMidiInScale(scale, midi);
          const isRoot = hasScale && isScaleRoot(scale, midi);
          const lockedOut = effectiveLock && !inScale;
          const isCKey = midi % 12 === 0;
          const displayLabel =
            (isTwoOct || hasScale) && isCKey
              ? noteNameWithOctave(midi)
              : noteLetter(midi);
          const ariaLabel = isTwoOct
            ? `Play ${noteNameWithOctave(midi)}`
            : `Play ${noteLetter(midi)}`;
          const kbdIdx = idx - kbdHintOffset;
          const kbdHint =
            kbdIdx >= 0 && kbdIdx < WHITE_KBD_HINTS.length
              ? WHITE_KBD_HINTS[kbdIdx]
              : null;

          return (
            <button
              key={midi}
              type="button"
              disabled={lockedOut}
              className={[
                'piano-white-key',
                isTwoOct ? 'piano-white-key--2oct' : '',
                pressed ? 'is-pressed' : '',
                hasScale && inScale ? 'is-in-scale' : '',
                hasScale && !inScale ? 'is-out-of-scale' : '',
                lockedOut ? 'is-scale-locked' : '',
                isRoot ? 'is-scale-root' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ ['--key-color' as string]: color }}
              onPointerDown={(e) => handlePointerKeyDown(e, midi, lockedOut)}
              onPointerUp={handlePointerKeyUp}
              onPointerCancel={handlePointerKeyUp}
              onLostPointerCapture={handlePointerKeyUp}
              onKeyDown={(e) => handleKeyboardDown(e, midi, lockedOut)}
              onKeyUp={(e) => handleKeyboardUp(e, midi)}
              onBlur={() => releaseKeyboardNote(midi)}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={ariaLabel}
            >
              {isRoot && (
                <span className="piano-root-dot" aria-hidden="true" />
              )}
              <span className="piano-white-key__sticker">{displayLabel}</span>
              {kbdHint && (
                <span className="piano-white-key__kbd piano-key-kbd">
                  {kbdHint}
                </span>
              )}
            </button>
          );
        })}

        <div className="piano-black-layer">
          {blackKeyDefs.map((bk) => {
            const midi = baseMidi + bk.offset;
            const pressed = isLit(midi);
            const inScale = !hasScale || isMidiInScale(scale, midi);
            const isRoot = hasScale && isScaleRoot(scale, midi);
            const lockedOut = effectiveLock && !inScale;
            const leftPercent =
              (bk.boundaryIndex / whiteOffsets.length) * 100;
            const widthPercent = (1 / whiteOffsets.length) * 62;
            const label = noteLetter(midi);
            const ariaLabel = isTwoOct
              ? `Play ${noteNameWithOctave(midi)}`
              : `Play ${label}`;
            return (
              <button
                key={midi}
                type="button"
                disabled={lockedOut}
                className={[
                  'piano-black-key',
                  isTwoOct ? 'piano-black-key--2oct' : '',
                  pressed ? 'is-pressed' : '',
                  hasScale && inScale ? 'is-in-scale' : '',
                  hasScale && !inScale ? 'is-out-of-scale' : '',
                  lockedOut ? 'is-scale-locked' : '',
                  isRoot ? 'is-scale-root' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  left: `${leftPercent}%`,
                  width: `${widthPercent}%`,
                }}
                onPointerDown={(e) => handlePointerKeyDown(e, midi, lockedOut)}
                onPointerUp={handlePointerKeyUp}
                onPointerCancel={handlePointerKeyUp}
                onLostPointerCapture={handlePointerKeyUp}
                onKeyDown={(e) => handleKeyboardDown(e, midi, lockedOut)}
                onKeyUp={(e) => handleKeyboardUp(e, midi)}
                onBlur={() => releaseKeyboardNote(midi)}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={ariaLabel}
              >
                {isRoot && (
                  <span className="piano-root-dot" aria-hidden="true" />
                )}
                <span className="piano-black-key__label">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// MARK: - Pro Sound Lab Bar & Live Master FX Strip (Shared by BassDeck & SynthDeck in Pro Jam)

const QUANTIZE_OPTIONS: readonly { id: RecordQuantizeMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: '1/8', label: '1/8' },
  { id: '1/16', label: '1/16' },
];

export interface ProSoundLabBarProps {
  octaves: 1 | 2;
  onChangeOctaves: (oct: 1 | 2) => void;
  scale: ScaleId;
  onChangeScale: (scale: ScaleId) => void;
  scaleLock: boolean;
  onToggleScaleLock: () => void;
  recordQuantize: RecordQuantizeMode;
  onChangeRecordQuantize: (mode: RecordQuantizeMode) => void;
}

export function ProSoundLabBar({
  octaves,
  onChangeOctaves,
  scale,
  onChangeScale,
  scaleLock,
  onToggleScaleLock,
  recordQuantize,
  onChangeRecordQuantize,
}: ProSoundLabBarProps) {
  return (
    <div className="pro-lab-bar" role="region" aria-label="Pro Sound Lab">
      <div className="pro-lab-group">
        <span className="pro-lab-label">Keys</span>
        <div className="pro-seg-group" role="group" aria-label="Keyboard span">
          <button
            type="button"
            className={`pro-seg-btn ${octaves === 1 ? 'is-active' : ''}`}
            aria-pressed={octaves === 1}
            onClick={() => onChangeOctaves(1)}
          >
            1 Oct
          </button>
          <button
            type="button"
            className={`pro-seg-btn ${octaves === 2 ? 'is-active' : ''}`}
            aria-pressed={octaves === 2}
            onClick={() => onChangeOctaves(2)}
          >
            2 Oct
          </button>
        </div>
      </div>

      <div
        className="pro-lab-group pro-lab-group--scroll"
        role="group"
        aria-label="Scale guide"
      >
        <span className="pro-lab-label">Scale</span>
        <div className="pro-seg-group">
          {ALL_SCALES.map((scaleId) => {
            const def = SCALE_DEFINITIONS[scaleId];
            const active = scale === scaleId;
            return (
              <button
                key={scaleId}
                type="button"
                className={`pro-seg-btn ${active ? 'is-active--warm' : ''}`}
                aria-pressed={active}
                title={def.vibeHint}
                onClick={() => onChangeScale(scaleId)}
              >
                <span aria-hidden="true">{def.emoji}</span>
                <span>{def.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {scale !== 'free' && (
          <button
            type="button"
            className={`pro-pill-btn ${scaleLock ? 'is-locked' : ''}`}
            aria-pressed={scaleLock}
            title={
              scaleLock
                ? 'Unlock all keys'
                : 'Lock out-of-scale keys for zero wrong notes!'
            }
            onClick={onToggleScaleLock}
          >
            <span aria-hidden="true">🔒</span>
            <span>{scaleLock ? 'Locked' : 'Lock'}</span>
          </button>
        )}
      </div>

      <div className="pro-lab-group">
        <span className="pro-lab-label">Snap Rec</span>
        <div
          className="pro-seg-group"
          role="group"
          aria-label="Record quantize"
        >
          {QUANTIZE_OPTIONS.map((opt) => {
            const active = recordQuantize === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`pro-seg-btn ${active ? 'is-active--mint' : ''}`}
                aria-pressed={active}
                onClick={() => onChangeRecordQuantize(opt.id)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const FILTER_MIN_HZ = 400;
const FILTER_MAX_HZ = 18000;
const FILTER_LOG_RATIO = Math.log(FILTER_MAX_HZ / FILTER_MIN_HZ);

function hzToFilterSlider(hz: number): number {
  const clamped = Math.min(FILTER_MAX_HZ, Math.max(FILTER_MIN_HZ, hz));
  return Math.round(
    (Math.log(clamped / FILTER_MIN_HZ) / FILTER_LOG_RATIO) * 100
  );
}

function filterSliderToHz(sliderPct: number): number {
  const t = Math.min(1, Math.max(0, sliderPct / 100));
  if (t >= 0.995) return FILTER_MAX_HZ;
  return Math.round(FILTER_MIN_HZ * Math.exp(FILTER_LOG_RATIO * t));
}

function formatFilterLabel(hz: number): string {
  if (hz >= 17200) return 'Open';
  if (hz >= 1000) return `${(hz / 1000).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

export interface ProMasterFxStripProps {
  fx: MasterFxSettings;
  onChangeFx: (patch: Partial<MasterFxSettings>) => void;
}

export function ProMasterFxStrip({ fx, onChangeFx }: ProMasterFxStripProps) {
  const [expanded, setExpanded] = useState(false);

  const filterSliderVal = hzToFilterSlider(fx.filterCutoffHz);
  const echoPct = Math.round((fx.delayMix / 0.5) * 100);
  const reverbPct = Math.round((fx.reverbMix / 0.6) * 100);

  const isCustomFx =
    Math.abs(fx.filterCutoffHz - DEFAULT_FX_SETTINGS.filterCutoffHz) > 80 ||
    Math.abs(fx.delayMix - DEFAULT_FX_SETTINGS.delayMix) > 0.005 ||
    Math.abs(fx.reverbMix - DEFAULT_FX_SETTINGS.reverbMix) > 0.005;

  return (
    <div
      className="pro-fx-strip"
      role="region"
      aria-label="Live Master FX Strip"
    >
      <button
        type="button"
        className="pro-fx-toggle-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span aria-hidden="true">🎛️</span>
        <span>Live FX</span>
        {isCustomFx && <span className="pro-fx-active-dot" aria-hidden="true" />}
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
      </button>

      {!expanded && (
        <button
          type="button"
          className="pro-fx-summary"
          onClick={() => setExpanded(true)}
          title="Open Filter, Space Echo, and Room Reverb sliders"
        >
          <span>🎚️ {formatFilterLabel(fx.filterCutoffHz)}</span>
          <span aria-hidden="true">·</span>
          <span>🌌 Echo {echoPct}%</span>
          <span aria-hidden="true">·</span>
          <span>🏛️ Reverb {reverbPct}%</span>
        </button>
      )}

      {expanded && (
        <div className="pro-fx-controls">
          <label className="pro-fx-slider-item">
            <span className="pro-fx-slider-head">
              <span>🎚️ Filter Sweep</span>
              <span className="pro-fx-slider-val">
                {formatFilterLabel(fx.filterCutoffHz)}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={filterSliderVal}
              aria-label="Filter Sweep"
              className="pro-fx-range"
              style={{ ['--fx-accent' as string]: '#F97316' }}
              onChange={(e) =>
                onChangeFx({
                  filterCutoffHz: filterSliderToHz(Number(e.target.value)),
                })
              }
            />
          </label>

          <label className="pro-fx-slider-item">
            <span className="pro-fx-slider-head">
              <span>🌌 Space Echo</span>
              <span className="pro-fx-slider-val">{echoPct}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={echoPct}
              aria-label="Space Echo"
              className="pro-fx-range"
              style={{ ['--fx-accent' as string]: '#38BDF8' }}
              onChange={(e) =>
                onChangeFx({
                  delayMix: (Number(e.target.value) / 100) * 0.5,
                })
              }
            />
          </label>

          <label className="pro-fx-slider-item">
            <span className="pro-fx-slider-head">
              <span>🏛️ Room Reverb</span>
              <span className="pro-fx-slider-val">{reverbPct}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={reverbPct}
              aria-label="Room Reverb"
              className="pro-fx-range"
              style={{ ['--fx-accent' as string]: '#34D399' }}
              onChange={(e) =>
                onChangeFx({
                  reverbMix: (Number(e.target.value) / 100) * 0.6,
                })
              }
            />
          </label>
        </div>
      )}

      {isCustomFx && (
        <button
          type="button"
          className="pro-fx-reset-btn"
          onClick={() => onChangeFx({ ...DEFAULT_FX_SETTINGS })}
        >
          ↺ Reset FX
        </button>
      )}
    </div>
  );
}
