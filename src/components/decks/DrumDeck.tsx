import { useState } from 'react';
import { Circle, Square, Trash2 } from 'lucide-react';
import {
  ALL_DRUM_LANES,
  DRUM_STEP_COUNT,
  DrumLaneMeta,
  drumPatternHitCount,
} from '../../core/models';
import type { DrumLane } from '../../core/types';
import { useStudio } from '../../state/StudioContext';
import { DeckUndoButton } from './DeckLayerStrip';

const PAD_DECOR: Record<
  DrumLane,
  { emoji: string; subtitle: string; kbdHint: string }
> = {
  kick: { emoji: '🥁', subtitle: 'BOOM!', kbdHint: '1' },
  snare: { emoji: '⚡', subtitle: 'CRACK!', kbdHint: '2' },
  hihat: { emoji: '✨', subtitle: 'TSS!', kbdHint: '3' },
  clap: { emoji: '👏', subtitle: 'CLAP!', kbdHint: '4' },
};

export function DrumDeck() {
  const {
    project,
    audioSnapshot,
    triggerDrum,
    toggleDrumCell,
    surpriseBeat,
    clearMemberTrack,
    triggerFourBarRecord,
  } = useStudio();

  const [pressedLanes, setPressedLanes] = useState<Set<DrumLane>>(
    () => new Set()
  );

  const isRec = audioSnapshot.recordingMember === 'dinoDrummer';
  const hitCount = drumPatternHitCount(project.drumPattern);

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

      <div className="drum-deck-body">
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

        {/* Interactive 4x8 Step Sequencer Grid */}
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
                audioSnapshot.currentStep === step;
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
                    audioSnapshot.currentStep === step;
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
      </div>
    </section>
  );
}
