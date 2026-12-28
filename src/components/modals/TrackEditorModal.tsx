import { useEffect, useRef, useState } from 'react';
import {
  Play,
  PlusCircle,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ALL_PARROT_VOICE_FX,
  ALL_SCALES,
  ALL_SYNTH_VOICES,
  BEATS_PER_BAR,
  BandMemberMeta,
  LOOP_BARS,
  MAX_PARROT_CLIPS,
  ParrotVoiceFXMeta,
  SCALE_DEFINITIONS,
  SynthVoiceMeta,
  TOTAL_LOOP_BEATS,
  isMidiInScale,
  isScaleRoot,
  layersForMember,
  notesForMember,
  wrappedBeat,
} from '../../core/models';
import {
  MusicalPalette,
  isBlackKey,
  noteLetter,
  noteNameWithOctave,
} from '../../core/theme';
import type {
  BandMember,
  NoteEvent,
  ScaleId,
  TrackLayer,
} from '../../core/types';
import { ParrotClipDisplay, TrackLayerDisplay } from '../../state/displayHelpers';
import { useStudio } from '../../state/StudioContext';
import '../../styles/pro-decks.css';

const EDITABLE_MEMBERS: readonly BandMember[] = [
  'bassBear',
  'synthUnicorn',
  'sillyParrot',
];
const BASS_CORE_NOTES = [36, 38, 40, 41, 43, 45, 47, 48];
const SYNTH_CORE_NOTES = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72];
const BASS_PRO_NOTES = Array.from({ length: 25 }, (_, i) => 36 + i); // C2..C4
const SYNTH_PRO_NOTES = Array.from({ length: 25 }, (_, i) => 48 + i); // C3..C5

const NOTE_LENGTH_OPTIONS = [
  { beats: 0.25, label: '¼', title: '16th note (¼ beat)' },
  { beats: 0.5, label: '½', title: '8th note (½ beat)' },
  { beats: 1, label: '1', title: 'Quarter note (1 beat)' },
  { beats: 2, label: '2', title: 'Half note (2 beats)' },
] as const;

type PianoRollGridSnap = '1/8' | '1/16';

interface ResizeDraft {
  noteId: string;
  durationBeats: number;
}

function getPitchRows(
  member: BandMember,
  notes: NoteEvent[],
  isPro: boolean
): number[] {
  const baseRows =
    member === 'bassBear'
      ? isPro
        ? BASS_PRO_NOTES
        : BASS_CORE_NOTES
      : isPro
        ? SYNTH_PRO_NOTES
        : SYNTH_CORE_NOTES;
  const set = new Set<number>(baseRows);
  for (const note of notes) {
    set.add(note.midiNote);
  }
  return Array.from(set).sort((a, b) => b - a);
}

function wrappedNoteSegments(
  startBeat: number,
  durationBeats: number
): Array<{ start: number; length: number }> {
  const start = wrappedBeat(startBeat);
  const length = Math.min(Math.max(0.25, durationBeats), TOTAL_LOOP_BEATS);
  const fits = Math.min(length, TOTAL_LOOP_BEATS - start);
  if (fits < length - 0.01) {
    return [
      { start, length: fits },
      { start: 0, length: length - fits },
    ];
  }
  return [{ start, length: fits }];
}

function formatBeatsShort(beats: number): string {
  if (beats === 0.25) return '¼b';
  if (beats === 0.5) return '½b';
  if (Number.isInteger(beats)) return `${beats}b`;
  return `${beats.toFixed(2).replace(/0$/, '')}b`;
}

export function TrackEditorModal() {
  const {
    studioTier,
    modals,
    closeAllModals,
    project,
    audioSnapshot,
    togglePlayback,
    canUndo,
    undoMember,
    triggerNoteOn,
    triggerNoteOff,
    toggleLayerMuteAction,
    deleteLayerAction,
    swapLayerVoiceAction,
    nudgeLayerAction,
    quantiseLayerAction,
    createLayerAction,
    paintNoteAction,
    updateNoteAction,
    deleteNoteAction,
    selectParrotClipAction,
    setParrotStartBeatAction,
    setParrotRepeatEveryBarAction,
    setParrotFxAction,
    toggleParrotClipMuteAction,
    renameParrotClipAction,
    deleteParrotClipAction,
    previewParrotClipAction,
  } = useStudio();

  const initialMember: BandMember =
    modals.trackEditorMember &&
    EDITABLE_MEMBERS.includes(modals.trackEditorMember)
      ? modals.trackEditorMember
      : 'bassBear';

  const [member, setMember] = useState<BandMember>(initialMember);
  const [selectedLayerID, setSelectedLayerID] = useState<string | null>(null);
  const [gridSnap, setGridSnap] = useState<PianoRollGridSnap>('1/8');
  const [brushDuration, setBrushDuration] = useState<number>(0.5);
  const [rollScale, setRollScale] = useState<ScaleId>('free');
  const [resizeDraft, setResizeDraft] = useState<ResizeDraft | null>(null);

  const previewTimersRef = useRef<Map<number, number>>(new Map());
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const suppressGridClickUntilRef = useRef<number>(0);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  const isPro = studioTier === 'pro';

  useEffect(() => {
    if (modals.trackEditorMember) {
      const normalized = EDITABLE_MEMBERS.includes(modals.trackEditorMember)
        ? modals.trackEditorMember
        : 'bassBear';
      setMember(normalized);
    }
  }, [modals.trackEditorMember]);

  const layers = layersForMember(project, member);
  const notes = notesForMember(project, member);

  // Keep paint layer synced whenever member or layers change
  useEffect(() => {
    if (member === 'sillyParrot') {
      setSelectedLayerID(null);
      return;
    }
    if (selectedLayerID && layers.some((l) => l.id === selectedLayerID)) {
      return;
    }
    const preferred =
      [...layers].reverse().find((l) => !l.isMuted) ??
      layers[layers.length - 1] ??
      null;
    setSelectedLayerID(preferred?.id ?? null);
  }, [layers, member, selectedLayerID]);

  // Clear preview timers and any active resize drag listeners on unmount
  useEffect(() => {
    const timers = previewTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  // Scroll 2-octave Pro piano roll gently to show the active octave when switching member/opening
  useEffect(() => {
    if (!modals.trackEditorMember || member === 'sillyParrot' || !isPro) return;
    const el = viewportRef.current;
    if (!el) return;
    const currentNotes = notesForMember(projectRef.current, member);
    const rowsForCenter = getPitchRows(member, currentNotes, true);
    const targetMidi =
      currentNotes.length > 0
        ? Math.round(
            currentNotes.reduce((sum, n) => sum + n.midiNote, 0) /
              currentNotes.length
          )
        : member === 'bassBear'
          ? 42
          : 64;
    const targetIdx = Math.max(
      0,
      rowsForCenter.findIndex((m) => m <= targetMidi)
    );
    const rowH = 24;
    const desiredScrollTop = Math.max(
      0,
      targetIdx * rowH - Math.max(120, el.clientHeight / 2)
    );
    el.scrollTop = desiredScrollTop;
  }, [isPro, member, modals.trackEditorMember]);

  if (!modals.trackEditorMember) return null;

  const paintLayer: TrackLayer | null =
    layers.find((l) => l.id === selectedLayerID) ??
    [...layers].reverse().find((l) => !l.isMuted) ??
    layers[layers.length - 1] ??
    null;

  const playPreviewNote = (midiNote: number, durationBeats = 0.5) => {
    if (member !== 'bassBear' && member !== 'synthUnicorn') return;
    const prevTimer = previewTimersRef.current.get(midiNote);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    triggerNoteOn(member, midiNote, 92, paintLayer?.voice);
    const ms = Math.min(480, Math.max(170, Math.round(durationBeats * 260)));
    const timer = window.setTimeout(() => {
      triggerNoteOff(member, midiNote);
      previewTimersRef.current.delete(midiNote);
    }, ms);
    previewTimersRef.current.set(midiNote, timer);
  };

  const badgeCount = (m: BandMember): number => {
    if (m === 'bassBear') return project.bassLayers.length;
    if (m === 'synthUnicorn') return project.synthLayers.length;
    if (m === 'sillyParrot') return project.parrotClips.length;
    return 0;
  };

  const stepBeats = gridSnap === '1/16' ? 0.25 : 0.5;
  const totalSteps = TOTAL_LOOP_BEATS / stepBeats; // 32 or 64
  const stepsPerBar = BEATS_PER_BAR / stepBeats; // 8 or 16
  const stepsPerBeat = 1 / stepBeats; // 2 or 4
  const stepWidth = gridSnap === '1/16' ? 20 : 28;
  const pixelsPerBeat = stepWidth / stepBeats;

  const rows = getPitchRows(member, notes, isPro);
  const rowHeight = isPro ? 24 : member === 'bassBear' ? 34 : 26;
  const totalGridWidth = totalSteps * stepWidth;
  const totalGridHeight = rows.length * rowHeight;
  const layerMap = new Map(layers.map((l) => [l.id, l]));

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (member !== 'bassBear' && member !== 'synthUnicorn') return;
    if (performance.now() < suppressGridClickUntilRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rowIdx = Math.min(Math.max(Math.floor(y / rowHeight), 0), rows.length - 1);
    const stepIdx = Math.min(
      Math.max(Math.floor(x / stepWidth), 0),
      totalSteps - 1
    );
    const midi = rows[rowIdx];
    const startBeat = stepIdx * stepBeats;
    const usedId = paintNoteAction(
      member,
      paintLayer?.id,
      midi,
      startBeat,
      brushDuration
    );
    if (usedId) {
      setSelectedLayerID(usedId);
    }
    playPreviewNote(midi, brushDuration);
  };

  const handleStartResizeNote = (
    e: React.PointerEvent<HTMLDivElement>,
    note: NoteEvent
  ) => {
    if (member !== 'bassBear' && member !== 'synthUnicorn') return;
    e.stopPropagation();
    e.preventDefault();
    resizeCleanupRef.current?.();

    const initiatingPointerId = e.pointerId;
    const startClientX = e.clientX;
    const initialDuration = Math.min(8, Math.max(0.25, note.durationBeats));
    let latestDuration = initialDuration;
    const targetMember = member;

    try {
      e.currentTarget.setPointerCapture(initiatingPointerId);
    } catch {
      // Ignore unsupported capture in test environments
    }

    setResizeDraft({ noteId: note.id, durationBeats: initialDuration });

    const onPointerMove = (moveEv: PointerEvent) => {
      if (moveEv.pointerId !== initiatingPointerId) return;
      const dx = moveEv.clientX - startClientX;
      const deltaBeats = dx / pixelsPerBeat;
      const snapped =
        Math.round((initialDuration + deltaBeats) / 0.25) * 0.25;
      const clamped = Math.min(8, Math.max(0.25, snapped));
      if (clamped !== latestDuration) {
        latestDuration = clamped;
        setResizeDraft({ noteId: note.id, durationBeats: clamped });
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      resizeCleanupRef.current = null;
    };

    const onPointerUp = (upEv: PointerEvent) => {
      if (upEv.pointerId !== initiatingPointerId) return;
      cleanup();
      suppressGridClickUntilRef.current = performance.now() + 150;
      setResizeDraft(null);
      if (Math.abs(latestDuration - initialDuration) >= 0.01) {
        updateNoteAction(targetMember, note.id, {
          durationBeats: latestDuration,
        });
      }
    };

    const onPointerCancel = (cancelEv: PointerEvent) => {
      if (cancelEv.pointerId !== initiatingPointerId) return;
      cleanup();
      suppressGridClickUntilRef.current = performance.now() + 150;
      setResizeDraft(null);
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const handleResizeKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    note: NoteEvent
  ) => {
    if (member !== 'bassBear' && member !== 'synthUnicorn') return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.stopPropagation();
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 0.25 : -0.25;
    const nextDur = Math.min(
      8,
      Math.max(0.25, Math.round((note.durationBeats + delta) / 0.25) * 0.25)
    );
    if (Math.abs(nextDur - note.durationBeats) >= 0.01) {
      updateNoteAction(member, note.id, { durationBeats: nextDur });
    }
  };

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Track Editor"
      onClick={closeAllModals}
    >
      <div
        className="studio-modal studio-modal--wide"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="studio-modal__header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 className="studio-modal__title">
              <span aria-hidden="true">✏️</span> Track Editor
            </h2>

            <div className="chunky-pill-group" style={{ height: 38, boxShadow: '0 2px 0 #1E2338' }}>
              {EDITABLE_MEMBERS.map((m) => {
                const meta = BandMemberMeta[m];
                const active = member === m;
                const count = badgeCount(m);
                return (
                  <button
                    key={m}
                    type="button"
                    className={`chunky-seg-btn ${active ? 'is-active-dark-text' : ''}`}
                    style={active ? { background: meta.accentColorHex } : undefined}
                    onClick={() => setMember(m)}
                  >
                    <span aria-hidden="true">{meta.emoji}</span>
                    <span>{meta.shortName}</span>
                    {count > 0 && (
                      <span
                        style={{
                          padding: '1px 5px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.8)',
                          fontSize: '0.7rem',
                        }}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: audioSnapshot.isPlaying
                  ? '#EF4444'
                  : '#4ADE80',
                ['--btn-fg' as string]: audioSnapshot.isPlaying
                  ? '#FFFFFF'
                  : '#1E2338',
              }}
              onClick={togglePlayback}
            >
              {audioSnapshot.isPlaying ? (
                <Square size={12} fill="currentColor" strokeWidth={2.5} />
              ) : (
                <Play size={12} fill="currentColor" strokeWidth={2.5} />
              )}
              <span>{audioSnapshot.isPlaying ? 'Stop' : 'Play'}</span>
            </button>

            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: '#BFDBFE',
                ['--btn-fg' as string]: '#1E3A8A',
              }}
              onClick={() => undoMember(member)}
              disabled={!canUndo(member)}
            >
              <RotateCcw size={13} strokeWidth={2.8} />
              <span>Undo</span>
            </button>

            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: '#1E2338',
                ['--btn-fg' as string]: '#FFFFFF',
              }}
              onClick={closeAllModals}
            >
              Done
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="studio-modal__body">
          {member !== 'sillyParrot' ? (
            <>
              {/* Piano Roll Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.02rem' }}>
                      {BandMemberMeta[member].emoji} 4-Bar Note Grid
                      {isPro
                        ? member === 'bassBear'
                          ? ' (C2–C4)'
                          : ' (C3–C5)'
                        : ''}
                    </strong>
                    {paintLayer && (
                      <span
                        className="deck-status-pill"
                        style={{
                          background: `${paintLayer.colorHex}33`,
                          borderColor: paintLayer.colorHex,
                        }}
                      >
                        Painting: {paintLayer.name}
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#535A7A' }}>
                    Tap empty to paint · Drag right edge to resize · Tap note to erase
                  </span>
                </div>

                {/* Piano Roll Pro Toolbar (Grid Snap, Note Length Brush, Scale Highlight) */}
                <div
                  className="piano-roll-toolbar"
                  role="toolbar"
                  aria-label="Piano Roll Tools"
                >
                  <div className="pro-lab-group">
                    <span className="pro-lab-label">Grid</span>
                    <div
                      className="pro-seg-group"
                      role="group"
                      aria-label="Piano roll grid snap"
                    >
                      <button
                        type="button"
                        className={`pro-seg-btn ${gridSnap === '1/8' ? 'is-active' : ''}`}
                        aria-pressed={gridSnap === '1/8'}
                        onClick={() => setGridSnap('1/8')}
                      >
                        1/8
                      </button>
                      <button
                        type="button"
                        className={`pro-seg-btn ${gridSnap === '1/16' ? 'is-active' : ''}`}
                        aria-pressed={gridSnap === '1/16'}
                        onClick={() => setGridSnap('1/16')}
                      >
                        1/16
                      </button>
                    </div>
                  </div>

                  <div className="pro-lab-group">
                    <span className="pro-lab-label">Note Length</span>
                    <div
                      className="pro-seg-group"
                      role="group"
                      aria-label="Note length brush"
                    >
                      {NOTE_LENGTH_OPTIONS.map((opt) => {
                        const active = brushDuration === opt.beats;
                        return (
                          <button
                            key={opt.beats}
                            type="button"
                            className={`pro-seg-btn ${active ? 'is-active--mint' : ''}`}
                            aria-pressed={active}
                            title={opt.title}
                            onClick={() => setBrushDuration(opt.beats)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className="pro-lab-group pro-lab-group--scroll"
                    role="group"
                    aria-label="Piano roll scale highlight"
                  >
                    <span className="pro-lab-label">Scale</span>
                    <div className="pro-seg-group">
                      {ALL_SCALES.map((scaleId) => {
                        const def = SCALE_DEFINITIONS[scaleId];
                        const active = rollScale === scaleId;
                        return (
                          <button
                            key={scaleId}
                            type="button"
                            className={`pro-seg-btn ${active ? 'is-active--warm' : ''}`}
                            aria-pressed={active}
                            title={def.vibeHint}
                            onClick={() => setRollScale(scaleId)}
                          >
                            <span aria-hidden="true">{def.emoji}</span>
                            <span>{def.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Unified 2D Scrollable Piano Roll with Sticky Keys & Sticky Bar Headers */}
                <div className="piano-roll-viewport" ref={viewportRef}>
                  <div className="piano-roll-grid-layout">
                    {/* Top-Left Sticky Corner */}
                    <div className="piano-roll-corner-hdr">NOTE</div>

                    {/* Top Sticky Bars Header */}
                    <div
                      className="piano-roll-bars-hdr piano-roll-bars-sticky"
                      style={{ width: totalGridWidth }}
                    >
                      {Array.from({ length: LOOP_BARS }, (_, bar) => {
                        const isCurrent =
                          audioSnapshot.isPlaying &&
                          audioSnapshot.countInBeat === null &&
                          audioSnapshot.currentBar === bar;
                        return (
                          <div
                            key={bar}
                            className="piano-roll-bar-cell"
                            style={{
                              background: isCurrent
                                ? '#FF5E7E'
                                : bar % 2 === 0
                                  ? '#FBF8F1'
                                  : '#F1ECFC',
                              color: isCurrent ? '#FFFFFF' : '#1E2338',
                            }}
                          >
                            Bar {bar + 1}
                          </div>
                        );
                      })}
                    </div>

                    {/* Left Sticky Note Labels */}
                    <div className="piano-roll-keys-sticky">
                      {rows.map((midi) => {
                        const black = isBlackKey(midi);
                        const hasScale = rollScale !== 'free';
                        const inScale = !hasScale || isMidiInScale(rollScale, midi);
                        const isRoot = hasScale && isScaleRoot(rollScale, midi);
                        return (
                          <button
                            key={midi}
                            type="button"
                            className={[
                              'piano-roll-key-btn',
                              black ? 'is-black' : '',
                              isRoot ? 'is-scale-root' : '',
                              hasScale && !inScale ? 'is-out-of-scale' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            style={{ height: rowHeight }}
                            onClick={() => playPreviewNote(midi, brushDuration)}
                            title={`Preview ${noteNameWithOctave(midi)}`}
                          >
                            <span
                              className="piano-roll-key-swatch"
                              style={{ background: MusicalPalette.color(midi) }}
                            />
                            <span
                              style={{
                                flex: 1,
                                textAlign: 'center',
                                fontSize: isPro ? '0.67rem' : '0.72rem',
                              }}
                            >
                              {noteNameWithOctave(midi)}
                            </span>
                            {isRoot && (
                              <span
                                className="piano-roll-key-root-dot"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Interactive Note Grid Canvas */}
                    <div
                      className="piano-roll-grid-canvas"
                      style={{
                        width: totalGridWidth,
                        height: totalGridHeight,
                      }}
                      onClick={handleGridClick}
                    >
                      {/* Alternating bar backgrounds */}
                      {Array.from({ length: LOOP_BARS }, (_, bar) => (
                        <div
                          key={`bar-bg-${bar}`}
                          style={{
                            position: 'absolute',
                            left: bar * stepsPerBar * stepWidth,
                            top: 0,
                            width: stepsPerBar * stepWidth,
                            height: totalGridHeight,
                            background: bar % 2 === 0 ? '#FFFDF9' : '#F7F4FF',
                            pointerEvents: 'none',
                          }}
                        />
                      ))}

                      {/* Pitch Row Backgrounds & Scale Highlighting */}
                      {rows.map((midi, rowIdx) => {
                        const hasScale = rollScale !== 'free';
                        const inScale = !hasScale || isMidiInScale(rollScale, midi);
                        const isRoot = hasScale && isScaleRoot(rollScale, midi);
                        let rowBg = isBlackKey(midi)
                          ? 'rgba(30, 35, 56, 0.055)'
                          : 'transparent';
                        if (hasScale) {
                          if (isRoot) {
                            rowBg = 'rgba(250, 204, 21, 0.22)';
                          } else if (inScale) {
                            rowBg = isBlackKey(midi)
                              ? 'rgba(99, 102, 241, 0.14)'
                              : 'rgba(99, 102, 241, 0.08)';
                          } else {
                            rowBg = 'rgba(30, 35, 56, 0.09)';
                          }
                        }
                        return (
                          <div
                            key={`row-line-${midi}`}
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: rowIdx * rowHeight,
                              width: totalGridWidth,
                              height: rowHeight,
                              background: rowBg,
                              borderBottom:
                                midi % 12 === 0
                                  ? '1.5px solid rgba(30, 35, 56, 0.24)'
                                  : '1px solid rgba(30, 35, 56, 0.11)',
                              pointerEvents: 'none',
                            }}
                          />
                        );
                      })}

                      {/* Vertical Beat & Subdivision Lines */}
                      {Array.from({ length: totalSteps - 1 }, (_, idx) => {
                        const step = idx + 1;
                        const isBar = step % stepsPerBar === 0;
                        const isBeat = step % stepsPerBeat === 0;
                        return (
                          <div
                            key={`col-line-${step}`}
                            style={{
                              position: 'absolute',
                              left: step * stepWidth,
                              top: 0,
                              bottom: 0,
                              width: isBar ? 2 : 1,
                              background: isBar
                                ? 'rgba(30, 35, 56, 0.45)'
                                : isBeat
                                  ? 'rgba(30, 35, 56, 0.19)'
                                  : 'rgba(30, 35, 56, 0.08)',
                              pointerEvents: 'none',
                            }}
                          />
                        );
                      })}

                      {/* Note Blocks with Click-to-Delete Body & Right-Edge Drag-Resize Handle */}
                      {notes.map((note) => {
                        const rowIdx = rows.indexOf(note.midiNote);
                        if (rowIdx < 0) return null;
                        const layer = note.layerID
                          ? layerMap.get(note.layerID)
                          : undefined;
                        const isMuted = Boolean(layer?.isMuted);
                        const color =
                          layer?.colorHex ??
                          BandMemberMeta[member].accentColorHex;
                        const isResizing = resizeDraft?.noteId === note.id;
                        const effectiveDuration = isResizing
                          ? resizeDraft.durationBeats
                          : note.durationBeats;
                        const segments = wrappedNoteSegments(
                          note.startBeat,
                          effectiveDuration
                        );

                        return segments.map((seg, segIdx) => {
                          const isLastSeg = segIdx === segments.length - 1;
                          const left = seg.start * pixelsPerBeat + 1.5;
                          const width = Math.max(
                            18,
                            seg.length * pixelsPerBeat - 3
                          );
                          const top = rowIdx * rowHeight + 2;
                          const height = Math.max(16, rowHeight - 4);
                          return (
                            <div
                              key={`${note.id}-${segIdx}`}
                              className={[
                                'piano-roll-note-wrap',
                                isMuted ? 'is-muted' : '',
                                isResizing ? 'is-resizing' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              style={{
                                left,
                                top,
                                width,
                                height,
                                background: color,
                                zIndex: isMuted ? 1 : 2,
                              }}
                              onClick={(ev) => ev.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="piano-roll-note-body"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  deleteNoteAction(member, note.id);
                                }}
                                title={`Tap to delete ${noteNameWithOctave(note.midiNote)}`}
                                aria-label={`Delete ${noteNameWithOctave(note.midiNote)}`}
                              >
                                {segIdx === 0 && width >= 22
                                  ? noteLetter(note.midiNote)
                                  : ''}
                              </button>

                              {isLastSeg && (
                                <div
                                  role="slider"
                                  tabIndex={0}
                                  aria-label={`Resize ${noteNameWithOctave(note.midiNote)} duration`}
                                  aria-valuemin={0.25}
                                  aria-valuemax={8}
                                  aria-valuenow={effectiveDuration}
                                  title="Drag left or right to resize note length"
                                  className="piano-roll-note-resize"
                                  onPointerDown={(ev) =>
                                    handleStartResizeNote(ev, note)
                                  }
                                  onClick={(ev) => ev.stopPropagation()}
                                  onKeyDown={(ev) =>
                                    handleResizeKeyDown(ev, note)
                                  }
                                />
                              )}

                              {isResizing && isLastSeg && (
                                <span
                                  className="piano-roll-note-dur-tag"
                                  aria-hidden="true"
                                >
                                  {formatBeatsShort(effectiveDuration)}
                                </span>
                              )}
                            </div>
                          );
                        });
                      })}

                      {/* Live Playhead */}
                      {audioSnapshot.isPlaying &&
                        audioSnapshot.countInBeat === null && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left:
                                (wrappedBeat(audioSnapshot.currentBeat) /
                                  TOTAL_LOOP_BEATS) *
                                totalGridWidth,
                              width: 3,
                              background: '#FF5E7E',
                              zIndex: 10,
                              pointerEvents: 'none',
                            }}
                          />
                        )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Layers List Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
                    Parts ({layers.length})
                  </strong>

                  <button
                    type="button"
                    className="chunky-btn chunky-btn--sm"
                    style={{ ['--btn-fill' as string]: '#FEF08A' }}
                    onClick={() => {
                      const created = createLayerAction(member);
                      if (created) setSelectedLayerID(created.id);
                    }}
                  >
                    <PlusCircle size={14} strokeWidth={2.8} />
                    <span>New Part</span>
                  </button>
                </div>

                {layers.length === 0 ? (
                  <div
                    className="modal-section-card"
                    style={{
                      alignItems: 'center',
                      textAlign: 'center',
                      borderStyle: 'dashed',
                    }}
                  >
                    <strong>No {BandMemberMeta[member].shortName} parts yet!</strong>
                    <span style={{ color: '#535A7A', fontSize: '0.86rem', fontWeight: 700 }}>
                      Tap any empty spot on the 4-bar grid above to paint notes, or
                      click + New Part.
                    </span>
                  </div>
                ) : (
                  layers.map((layer) => {
                    const count = TrackLayerDisplay.noteCount(layer, project);
                    const isPaint = paintLayer?.id === layer.id;
                    const emoji = TrackLayerDisplay.emoji(
                      layer,
                      project.customSample?.emoji
                    );
                    return (
                      <div
                        key={layer.id}
                        className="modal-section-card"
                        style={{
                          borderColor: isPaint ? layer.colorHex : '#1E2338',
                          background: isPaint
                            ? `color-mix(in srgb, ${layer.colorHex} 12%, #FFFFFF)`
                            : '#FFFDF7',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span
                              style={{
                                width: 13,
                                height: 13,
                                borderRadius: 999,
                                background: layer.colorHex,
                                border: '1.8px solid #1E2338',
                              }}
                            />
                            <span aria-hidden="true">{emoji}</span>
                            <strong
                              style={{
                                fontFamily: 'var(--font-display)',
                                textDecoration: layer.isMuted
                                  ? 'line-through'
                                  : 'none',
                                opacity: layer.isMuted ? 0.55 : 1,
                              }}
                            >
                              {layer.name}
                            </strong>
                            <span className="deck-status-pill">
                              {count} {count === 1 ? 'note' : 'notes'}
                            </span>
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <button
                              type="button"
                              className={`chunky-btn chunky-btn--xs ${
                                isPaint ? 'is-pressed' : ''
                              }`}
                              style={{
                                ['--btn-fill' as string]: isPaint
                                  ? layer.colorHex
                                  : '#F4F1FF',
                              }}
                              onClick={() => setSelectedLayerID(layer.id)}
                            >
                              {isPaint ? '✓ Painting' : '🎨 Paint'}
                            </button>

                            <button
                              type="button"
                              className="chunky-btn chunky-btn--xs"
                              style={{
                                ['--btn-fill' as string]: layer.isMuted
                                  ? '#EF4444'
                                  : '#F4F1FF',
                                ['--btn-fg' as string]: layer.isMuted
                                  ? '#FFFFFF'
                                  : '#1E2338',
                              }}
                              onClick={() =>
                                toggleLayerMuteAction(member, layer.id)
                              }
                            >
                              {layer.isMuted ? (
                                <VolumeX size={12} strokeWidth={2.8} />
                              ) : (
                                <Volume2 size={12} strokeWidth={2.8} />
                              )}
                              <span>{layer.isMuted ? 'Muted' : 'Mute'}</span>
                            </button>

                            <button
                              type="button"
                              className="chunky-btn chunky-btn--xs"
                              style={{
                                ['--btn-fill' as string]: '#E0F2FE',
                                ['--btn-fg' as string]: '#0C4A6E',
                              }}
                              onClick={() =>
                                nudgeLayerAction(member, layer.id, -0.5)
                              }
                              title="Move half a beat earlier"
                              aria-label="Move half a beat earlier"
                            >
                              ← -½
                            </button>

                            <button
                              type="button"
                              className="chunky-btn chunky-btn--xs"
                              style={{
                                ['--btn-fill' as string]: '#E0F2FE',
                                ['--btn-fg' as string]: '#0C4A6E',
                              }}
                              onClick={() =>
                                nudgeLayerAction(member, layer.id, 0.5)
                              }
                              title="Move half a beat later"
                              aria-label="Move half a beat later"
                            >
                              +½ →
                            </button>

                            <button
                              type="button"
                              className="chunky-btn chunky-btn--xs"
                              style={{ ['--btn-fill' as string]: '#FEF08A' }}
                              onClick={() =>
                                quantiseLayerAction(member, layer.id, stepBeats)
                              }
                              title={`Snap notes neatly to the ${gridSnap} beat grid`}
                            >
                              ✨ Snap to Beat
                            </button>

                            <button
                              type="button"
                              className="chunky-btn chunky-btn--xs"
                              style={{
                                ['--btn-fill' as string]: '#FFE4E6',
                                ['--btn-fg' as string]: '#BE123C',
                              }}
                              onClick={() => deleteLayerAction(member, layer.id)}
                              aria-label={`Delete ${layer.name}`}
                            >
                              <Trash2 size={12} strokeWidth={2.6} />
                            </button>
                          </div>
                        </div>

                        {member === 'synthUnicorn' && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '0.76rem',
                                fontWeight: 900,
                                color: '#535A7A',
                              }}
                            >
                              Sound:
                            </span>
                            {ALL_SYNTH_VOICES.map((voice) => {
                              const activeVoice = layer.voice === voice;
                              return (
                                <button
                                  key={voice}
                                  type="button"
                                  className={`chunky-btn chunky-btn--xs ${
                                    activeVoice ? 'is-pressed' : ''
                                  }`}
                                  style={{
                                    ['--btn-fill' as string]: activeVoice
                                      ? voice === 'customSampler'
                                        ? '#F43F5E'
                                        : '#C084FC'
                                      : '#F4F1FF',
                                    ['--btn-fg' as string]: activeVoice
                                      ? '#FFFFFF'
                                      : '#1E2338',
                                  }}
                                  onClick={() =>
                                    swapLayerVoiceAction(layer.id, voice)
                                  }
                                >
                                  <span>{SynthVoiceMeta[voice].emoji}</span>
                                  <span>
                                    {TrackLayerDisplay.shortVoiceName(voice)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            /* Silly Parrot 4-Bar Multi-Clip Visual Timeline + Clip Cards */
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
                    🦜 4-Bar Voice Clips Timeline
                  </strong>
                  <span className="parrot-count-badge">
                    {project.parrotClips.length}/{MAX_PARROT_CLIPS}
                  </span>
                </div>

                <div
                  style={{
                    borderRadius: 16,
                    border: '2.5px solid #1E2338',
                    overflow: 'hidden',
                    background: '#FFFFFF',
                  }}
                >
                  <div className="piano-roll-bars-hdr">
                    {Array.from({ length: LOOP_BARS }, (_, bar) => {
                      const isCurrent =
                        audioSnapshot.isPlaying &&
                        audioSnapshot.countInBeat === null &&
                        audioSnapshot.currentBar === bar;
                      return (
                        <div
                          key={bar}
                          className="piano-roll-bar-cell"
                          style={{
                            background: isCurrent
                              ? '#FF5E7E'
                              : bar % 2 === 0
                                ? '#FBF8F1'
                                : '#F1ECFC',
                            color: isCurrent ? '#FFFFFF' : '#1E2338',
                          }}
                        >
                          Bar {bar + 1}
                        </div>
                      );
                    })}
                  </div>

                  {project.parrotClips.length === 0 ? (
                    <div
                      style={{
                        padding: 28,
                        textAlign: 'center',
                        color: '#535A7A',
                        fontWeight: 700,
                      }}
                    >
                      No Silly Parrot recordings yet! Close Track Editor and tap
                      Say Something! to add up to 6 voice clips.
                    </div>
                  ) : (
                    <div style={{ position: 'relative' }}>
                      {project.parrotClips.map((clip, idx) => {
                        const color = ParrotClipDisplay.colorHex(idx);
                        const isSelected =
                          clip.id === project.selectedParrotClipID;
                        const blocks = ParrotClipDisplay.clipBlocks(
                          clip,
                          project.bpm
                        );
                        return (
                          <div
                            key={clip.id}
                            onClick={() => selectParrotClipAction(clip.id)}
                            style={{
                              position: 'relative',
                              height: 40,
                              borderBottom:
                                idx < project.parrotClips.length - 1
                                  ? '1px solid rgba(30,35,56,0.14)'
                                  : 'none',
                              cursor: 'pointer',
                              background: idx % 2 === 0 ? '#FFFDF9' : '#F8F6FF',
                            }}
                          >
                            {blocks.map((b, bIdx) => (
                              <div
                                key={bIdx}
                                style={{
                                  position: 'absolute',
                                  top: 5,
                                  bottom: 5,
                                  left: `${(b.start / TOTAL_LOOP_BEATS) * 100}%`,
                                  width: `${Math.max(
                                    6,
                                    (b.length / TOTAL_LOOP_BEATS) * 100
                                  )}%`,
                                  borderRadius: 9,
                                  background: clip.isMuted
                                    ? `${color}40`
                                    : color,
                                  border: isSelected
                                    ? '2.2px solid #FF5E7E'
                                    : `1.5px ${clip.isMuted ? 'dashed' : 'solid'} #1E2338`,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '0 7px',
                                  fontFamily: 'var(--font-display)',
                                  fontWeight: 700,
                                  fontSize: '0.76rem',
                                  color: '#1E2338',
                                  overflow: 'hidden',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {bIdx === 0 && (
                                  <>
                                    <span>{ParrotVoiceFXMeta[clip.fx].emoji}</span>
                                    <span>{clip.name}</span>
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        );
                      })}

                      {audioSnapshot.isPlaying &&
                        audioSnapshot.countInBeat === null && (
                          <div
                            className="parrot-playhead-line"
                            style={{
                              left: `${
                                (wrappedBeat(audioSnapshot.currentBeat) /
                                  TOTAL_LOOP_BEATS) *
                                100
                              }%`,
                            }}
                          />
                        )}
                    </div>
                  )}
                </div>
              </div>

              {/* Per-Clip Cards */}
              {project.parrotClips.map((clip, idx) => {
                const color = ParrotClipDisplay.colorHex(idx);
                const slotIdx = ParrotClipDisplay.slotIndex(clip.startBeat);
                const isSelected = clip.id === project.selectedParrotClipID;
                return (
                  <div
                    key={clip.id}
                    className="modal-section-card"
                    style={{
                      borderColor: isSelected ? '#FF5E7E' : '#1E2338',
                      background: `color-mix(in srgb, ${color} 10%, #FFFFFF)`,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 13,
                            height: 13,
                            borderRadius: 999,
                            background: color,
                            border: '1.6px solid #1E2338',
                          }}
                        />
                        <span>{ParrotVoiceFXMeta[clip.fx].emoji}</span>
                        <input
                          type="text"
                          value={clip.name}
                          onChange={(e) =>
                            renameParrotClipAction(clip.id, e.target.value)
                          }
                          aria-label={`Name for ${clip.name}`}
                          className="modal-text-input"
                          style={{
                            width: 150,
                            padding: '5px 9px',
                            fontSize: '0.88rem',
                          }}
                        />
                        <span className="deck-status-pill">
                          {clip.isQuickClip
                            ? clip.durationSec > 0
                              ? `${clip.durationSec.toFixed(1)}s`
                              : 'Quick Clip'
                            : '4-Bar Sync'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="chunky-btn chunky-btn--xs"
                          style={{ ['--btn-fill' as string]: '#BAE6FD' }}
                          onClick={() => previewParrotClipAction(clip.id)}
                        >
                          <Play size={11} fill="currentColor" strokeWidth={2.5} />
                          <span>Preview</span>
                        </button>

                        <button
                          type="button"
                          className="chunky-btn chunky-btn--xs"
                          style={{
                            ['--btn-fill' as string]: clip.isMuted
                              ? '#EF4444'
                              : '#F4F1FF',
                            ['--btn-fg' as string]: clip.isMuted
                              ? '#FFFFFF'
                              : '#1E2338',
                          }}
                          onClick={() => toggleParrotClipMuteAction(clip.id)}
                        >
                          {clip.isMuted ? (
                            <VolumeX size={12} strokeWidth={2.8} />
                          ) : (
                            <Volume2 size={12} strokeWidth={2.8} />
                          )}
                          <span>{clip.isMuted ? 'Muted' : 'Mute'}</span>
                        </button>

                        <button
                          type="button"
                          className="chunky-btn chunky-btn--xs"
                          style={{
                            ['--btn-fill' as string]: '#FFE4E6',
                            ['--btn-fg' as string]: '#BE123C',
                          }}
                          onClick={() => deleteParrotClipAction(clip.id)}
                          aria-label={`Delete ${clip.name}`}
                        >
                          <Trash2 size={12} strokeWidth={2.6} />
                        </button>
                      </div>
                    </div>

                    {/* Start Bar Picker + Every Bar */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          color: '#535A7A',
                        }}
                      >
                        Start at:
                      </span>
                      {Array.from(
                        { length: ParrotClipDisplay.slotCount },
                        (_, slot) => {
                          const chosen = slot === slotIdx;
                          return (
                            <button
                              key={slot}
                              type="button"
                              className={`chunky-btn chunky-btn--xs ${
                                chosen ? 'is-pressed' : ''
                              }`}
                              style={{
                                ['--btn-fill' as string]: chosen
                                  ? color
                                  : '#F4F1FF',
                                minWidth: 34,
                              }}
                              onClick={() => {
                                selectParrotClipAction(clip.id);
                                setParrotStartBeatAction(
                                  slot * ParrotClipDisplay.slotBeats,
                                  clip.id
                                );
                              }}
                            >
                              {ParrotClipDisplay.slotName(slot)}
                            </button>
                          );
                        }
                      )}

                      <button
                        type="button"
                        className={`chunky-btn chunky-btn--xs ${
                          clip.repeatEveryBar ? 'is-pressed' : ''
                        }`}
                        style={{
                          marginLeft: 'auto',
                          ['--btn-fill' as string]: clip.repeatEveryBar
                            ? '#2DD4BF'
                            : '#F4F1FF',
                        }}
                        onClick={() => {
                          selectParrotClipAction(clip.id);
                          setParrotRepeatEveryBarAction(
                            !clip.repeatEveryBar,
                            clip.id
                          );
                        }}
                      >
                        🔁 Every Bar
                      </button>
                    </div>

                    {/* Voice FX Picker */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          color: '#535A7A',
                        }}
                      >
                        Voice FX:
                      </span>
                      {ALL_PARROT_VOICE_FX.map((fx) => {
                        const chosen = clip.fx === fx;
                        return (
                          <button
                            key={fx}
                            type="button"
                            className={`chunky-btn chunky-btn--xs ${
                              chosen ? 'is-pressed' : ''
                            }`}
                            style={{
                              ['--btn-fill' as string]: chosen
                                ? ParrotClipDisplay.fxColor(fx)
                                : '#F4F1FF',
                            }}
                            onClick={() => {
                              selectParrotClipAction(clip.id);
                              setParrotFxAction(fx, clip.id);
                            }}
                          >
                            <span>{ParrotVoiceFXMeta[fx].emoji}</span>
                            <span>{ParrotClipDisplay.fxShortName(fx)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
