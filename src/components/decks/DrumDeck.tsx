import { useState } from 'react';
import { Circle, Square, Trash2 } from 'lucide-react';
import {
  ALL_DRUM_LANES,
  DRUM_STEP_COUNT,
  DRUM_STEP_COUNT_16,
  DrumLaneMeta,
  PRO_DRUM_PRESETS,
  drumPatternHitCount,
  drumPatternsEqual,
  getActiveDrumPattern16,
  getDrumResolution,
  getSwingAmount,
} from '../../core/models';
import type { DrumLane } from '../../core/types';
import { useStudio } from '../../state/StudioContext';
import { DeckUndoButton } from './DeckLayerStrip';
import '../../styles/pro-decks.css';

const PAD_DECOR: Record<
  DrumLane,
  { emoji: string; subtitle: string; kbdHint: string }
> = {
  kick: { emoji: '🥁', subtitle: 'BOOM!', kbdHint: '1' },
  snare: { emoji: '⚡', subtitle: 'CRACK!', kbdHint: '2' },
  hihat: { emoji: '✨', subtitle: 'TSS!', kbdHint: '3' },
  clap: { emoji: '👏', subtitle: 'CLAP!', kbdHint: '4' },
};

const SWING_OPTIONS = [
  { value: 0, label: 'Straight 0%' },
  { value: 0.25, label: 'Bounce 25%' },
  { value: 0.45, label: 'Shuffle 45%' },
] as const;

const STEP_16_LABELS = [
  '1', 'e', '&', 'a',
  '2', 'e', '&', 'a',
  '3', 'e', '&', 'a',
  '4', 'e', '&', 'a',
] as const;

export function DrumDeck() {
  const {
    studioTier,
    project,
    audioSnapshot,
    triggerDrum,
    toggleDrumCell,
    toggleDrum16Cell,
    setDrumResolutionAction,
    applyProDrumPreset,
    setSwingAmountAction,
    surpriseBeat,
    clearMemberTrack,
    triggerFourBarRecord,
  } = useStudio();

  const [pressedLanes, setPressedLanes] = useState<Set<DrumLane>>(
    () => new Set()
  );

  const isPro = studioTier === 'pro';
  const resolution = getDrumResolution(project);
  const is16Step = isPro && resolution === 16;
  const activePattern16 = is16Step ? getActiveDrumPattern16(project) : null;
  const swingAmount = getSwingAmount(project);

  const isRec = audioSnapshot.recordingMember === 'dinoDrummer';
  const hitCount = activePattern16
    ? drumPatternHitCount(activePattern16)
    : drumPatternHitCount(project.drumPattern);

  const playheadStep = is16Step
    ? audioSnapshot.currentStep
    : resolution === 16
      ? Math.floor(audioSnapshot.currentStep / 2)
      : audioSnapshot.currentStep;

  const pressLane = (lane: DrumLane) => {
    triggerDrum(lane, 114);
    setPressedLanes((prev) => {
      const next = new Set(prev);
      next.add(lane);
      return next;
    });
  };

  const releaseLane = (lane: DrumLane) => {
    setPressedLanes((prev) => {
      if (!prev.has(lane)) return prev;
      const next = new Set(prev);
      next.delete(lane);
      return next;
    });
  };

  const handlePadDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    lane: DrumLane
  ) => {
    e.preventDefault();
    pressLane(lane);
  };

  const handlePadKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    lane: DrumLane
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) {
        pressLane(lane);
      }
    }
  };

  const handlePadKeyUp = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    lane: DrumLane
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      releaseLane(lane);
    }
  };

  return (
    <section className="deck-card" aria-label="Dino Drummer Deck">
      <div className="deck-header">
        <div className="deck-header__left">
          <div className="deck-header__title">
            <span aria-hidden="true">🦖</span>
            <span>Dino Drummer</span>
          </div>

          {isRec ? (
            <span className="deck-status-pill deck-status-pill--live">
              {audioSnapshot.countInBeat !== null
                ? `● Count ${audioSnapshot.countInBeat}...`
                : `● Bar ${audioSnapshot.currentBar + 1}/4 · ${audioSnapshot.recordingNoteCount} ${
                    audioSnapshot.recordingNoteCount === 1 ? 'hit' : 'hits'
                  }`}
            </span>
          ) : (
            <span
              className={`deck-status-pill ${
                hitCount > 0 ? 'deck-status-pill--warm' : ''
              }`}
            >
              {hitCount} {hitCount === 1 ? 'hit' : 'hits'}
            </span>
          )}
        </div>

        <div className="deck-header__actions drum-header-actions">
          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: isRec ? '#F97316' : '#FF5E7E',
              ['--btn-fg' as string]: '#FFFFFF',
            }}
            onClick={() => triggerFourBarRecord('dinoDrummer')}
          >
            {isRec ? (
              <Square size={12} fill="currentColor" strokeWidth={2.5} />
            ) : (
              <Circle size={12} fill="currentColor" strokeWidth={2.5} />
            )}
            <span>{isRec ? 'Done' : 'Record'}</span>
          </button>

          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{ ['--btn-fill' as string]: '#FEF08A' }}
            onClick={surpriseBeat}
          >
            <span aria-hidden="true">🎲</span>
            <span>Surprise Beat</span>
          </button>

          <DeckUndoButton member="dinoDrummer" />

          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: '#FFE4E6',
              ['--btn-fg' as string]: '#BE123C',
            }}
            onClick={() => clearMemberTrack('dinoDrummer')}
            disabled={hitCount === 0}
          >
            <Trash2 size={13} strokeWidth={2.6} />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Pro Beat Bar (Pro Jam Ages 7-10 only) */}
      {isPro && (
        <div
          className="pro-beat-bar"
          role="region"
          aria-label="Pro Beat Controls"
        >
          <div className="pro-lab-group">
            <span className="pro-lab-label">Grid</span>
            <div
              className="pro-seg-group"
              role="group"
              aria-label="Drum step resolution"
            >
              <button
                type="button"
                className={`pro-seg-btn ${resolution === 8 ? 'is-active' : ''}`}
                aria-pressed={resolution === 8}
                onClick={() => setDrumResolutionAction(8)}
              >
                8-Step
              </button>
              <button
                type="button"
                className={`pro-seg-btn ${resolution === 16 ? 'is-active' : ''}`}
                aria-pressed={resolution === 16}
                onClick={() => setDrumResolutionAction(16)}
              >
                16-Step
              </button>
            </div>
          </div>

          <div className="pro-lab-group">
            <span className="pro-lab-label">Swing</span>
            <div
              className="pro-seg-group"
              role="group"
              aria-label="Groove swing"
            >
              {SWING_OPTIONS.map((opt) => {
                const active = Math.abs(swingAmount - opt.value) < 0.08;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`pro-seg-btn ${active ? 'is-active--warm' : ''}`}
                    aria-pressed={active}
                    onClick={() => setSwingAmountAction(opt.value)}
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
            aria-label="Pro 16-step beat presets"
          >
            <span className="pro-lab-label">Beats</span>
            {PRO_DRUM_PRESETS.map((preset) => {
              const isMatched =
                Boolean(activePattern16) &&
                drumPatternsEqual(activePattern16!, preset.pattern16);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`pro-pill-btn ${
                    isMatched ? 'is-preset-active' : ''
                  }`}
                  aria-pressed={isMatched}
                  onClick={() =>
                    applyProDrumPreset(
                      preset.pattern16,
                      preset.name,
                      preset.swing
                    )
                  }
                >
                  <span aria-hidden="true">{preset.emoji}</span>
                  <span>{preset.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div
        className={`drum-deck-body ${is16Step ? 'drum-deck-body--16' : ''}`}
      >
        {/* 4 Giant Tactile Hit Pads */}
        <div className="drum-pads-grid">
          {ALL_DRUM_LANES.map((lane) => {
            const meta = DrumLaneMeta[lane];
            const decor = PAD_DECOR[lane];
            const pressed = pressedLanes.has(lane);
            return (
              <button
                key={lane}
                type="button"
                className={`drum-hit-pad ${pressed ? 'is-pressed' : ''}`}
                style={{ ['--pad-color' as string]: meta.accentColorHex }}
                onPointerDown={(e) => handlePadDown(e, lane)}
                onPointerUp={() => releaseLane(lane)}
                onPointerCancel={() => releaseLane(lane)}
                onPointerLeave={() => releaseLane(lane)}
                onKeyDown={(e) => handlePadKeyDown(e, lane)}
                onKeyUp={(e) => handlePadKeyUp(e, lane)}
                onBlur={() => releaseLane(lane)}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={`Play ${meta.displayName} pad`}
              >
                <span className="drum-kbd-hint" aria-hidden="true">
                  {decor.kbdHint}
                </span>
                <span className="drum-hit-pad__emoji" aria-hidden="true">
                  {decor.emoji}
                </span>
                <span className="drum-hit-pad__label">{meta.shortLabel}</span>
                <span className="drum-hit-pad__sub">{decor.subtitle}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Step Sequencer Grid (4x8 in Little Jam / 8-Step, or 4x16 in Pro 16-Step) */}
        {is16Step && activePattern16 ? (
          <div
            className="drum-seq-panel drum-seq-panel--16"
            role="grid"
            aria-label="4 by 16 drum step sequencer"
          >
            <div className="drum-seq-scroll-16">
              <div className="drum-seq-inner-16">
                <div className="drum-seq-header drum-seq-header--16" role="row">
                  <span
                    style={{
                      fontSize: '0.64rem',
                      fontWeight: 900,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    16TH
                  </span>
                  {Array.from({ length: DRUM_STEP_COUNT_16 }, (_, step) => {
                    const isHead =
                      audioSnapshot.isPlaying &&
                      audioSnapshot.countInBeat === null &&
                      playheadStep === step;
                    const beatGroup = Math.floor(step / 4);
                    const isDownbeat = step % 4 === 0;
                    const isBeatStart = step > 0 && isDownbeat;
                    return (
                      <span
                        key={step}
                        className={[
                          'drum-seq-step-num',
                          'drum-seq-step-num--16',
                          isDownbeat ? 'is-downbeat' : '',
                          beatGroup % 2 === 1 ? 'is-beat-odd' : '',
                          isBeatStart ? 'is-beat-start' : '',
                          isHead ? 'is-playhead' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {STEP_16_LABELS[step]}
                      </span>
                    );
                  })}
                </div>

                {ALL_DRUM_LANES.map((lane) => {
                  const meta = DrumLaneMeta[lane];
                  return (
                    <div
                      key={lane}
                      className="drum-seq-row drum-seq-row--16"
                      role="row"
                      style={{ ['--lane-color' as string]: meta.accentColorHex }}
                    >
                      <button
                        type="button"
                        className="drum-seq-lane-tag drum-seq-lane-tag--16"
                        onClick={() => triggerDrum(lane, 110)}
                        title={`Preview ${meta.displayName}`}
                      >
                        {meta.shortLabel}
                      </button>

                      {Array.from({ length: DRUM_STEP_COUNT_16 }, (_, step) => {
                        const isActive = Boolean(activePattern16[lane][step]);
                        const isHead =
                          audioSnapshot.isPlaying &&
                          audioSnapshot.countInBeat === null &&
                          playheadStep === step;
                        const beatGroup = Math.floor(step / 4);
                        const isBeatStart = step > 0 && step % 4 === 0;
                        return (
                          <button
                            key={step}
                            type="button"
                            role="gridcell"
                            aria-label={`${meta.displayName} step ${step + 1} (${STEP_16_LABELS[step]})`}
                            aria-pressed={isActive}
                            onClick={() => toggleDrum16Cell(lane, step)}
                            className={[
                              'drum-seq-cell',
                              'drum-seq-cell--16',
                              beatGroup % 2 === 1
                                ? 'is-beat-odd'
                                : 'is-beat-even',
                              isBeatStart ? 'is-beat-start' : '',
                              isActive ? 'is-active' : '',
                              isHead ? 'is-playhead' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          >
                            {isActive && (
                              <span
                                className="drum-seq-cell__pip"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="drum-seq-panel"
            role="grid"
            aria-label="4 by 8 drum step sequencer"
          >
            <div className="drum-seq-header" role="row">
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 900,
                  color: 'var(--text-secondary)',
                }}
              >
                STEP
              </span>
              {Array.from({ length: DRUM_STEP_COUNT }, (_, step) => {
                const isHead =
                  audioSnapshot.isPlaying &&
                  audioSnapshot.countInBeat === null &&
                  playheadStep === step;
                return (
                  <span
                    key={step}
                    className={`drum-seq-step-num ${isHead ? 'is-playhead' : ''}`}
                  >
                    {step + 1}
                  </span>
                );
              })}
            </div>

            {ALL_DRUM_LANES.map((lane) => {
              const meta = DrumLaneMeta[lane];
              return (
                <div
                  key={lane}
                  className="drum-seq-row"
                  role="row"
                  style={{ ['--lane-color' as string]: meta.accentColorHex }}
                >
                  <button
                    type="button"
                    className="drum-seq-lane-tag"
                    onClick={() => triggerDrum(lane, 110)}
                    title={`Preview ${meta.displayName}`}
                  >
                    {meta.shortLabel}
                  </button>

                  {Array.from({ length: DRUM_STEP_COUNT }, (_, step) => {
                    const isActive = Boolean(project.drumPattern[lane][step]);
                    const isHead =
                      audioSnapshot.isPlaying &&
                      audioSnapshot.countInBeat === null &&
                      playheadStep === step;
                    return (
                      <button
                        key={step}
                        type="button"
                        role="gridcell"
                        aria-label={`${meta.displayName} step ${step + 1}`}
                        aria-pressed={isActive}
                        onClick={() => toggleDrumCell(lane, step)}
                        className={[
                          'drum-seq-cell',
                          step >= 4 ? 'is-second-half' : '',
                          isActive ? 'is-active' : '',
                          isHead ? 'is-playhead' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {isActive && (
                          <span
                            className="drum-seq-cell__pip"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
