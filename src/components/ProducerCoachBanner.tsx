import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  getCurrentProducerStep,
  getNextProducerMissionId,
  getProducerMission,
  getProducerPromptText,
} from '../core/producerMissions';
import { useStudio } from '../state/StudioContext';

const CONFETTI_COLORS = [
  '#FF595E',
  '#FFCA3A',
  '#52B788',
  '#38BDF8',
  '#C084FC',
  '#FF66B3',
  '#F59E0B',
];

export function ProducerCoachBanner() {
  const { producerState, startNextMission, dismissMission } = useStudio();
  const [hintOpen, setHintOpen] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);

  // Close hint when step or mission changes
  useEffect(() => {
    setHintOpen(false);
  }, [producerState.activeMissionId, producerState.currentStepIndex]);

  // Burst confetti when confettiBurstCount increments
  useEffect(() => {
    if (producerState.confettiBurstCount <= 0) return;
    setShowConfetti(true);
    const id = window.setTimeout(() => setShowConfetti(false), 2600);
    return () => window.clearTimeout(id);
  }, [producerState.confettiBurstCount]);

  if (!producerState.activeMissionId) {
    return showConfetti ? <ConfettiBurst /> : null;
  }

  const mission = getProducerMission(producerState.activeMissionId);
  const currentStep = getCurrentProducerStep(producerState);
  const nextMissionId = getNextProducerMissionId(mission.id);
  const promptText = getProducerPromptText(producerState, false);

  return (
    <>
      <div className="producer-banner-wrap">
        <div
          className={`producer-banner ${
            producerState.isMissionComplete ? 'is-complete' : ''
          }`}
          style={
            !producerState.isMissionComplete
              ? {
                  background: `linear-gradient(90deg, #FFFDF7 0%, color-mix(in srgb, ${mission.accentHex} 22%, #FFFDF7) 100%)`,
                }
              : undefined
          }
          role="region"
          aria-label="Producer Mission Coach"
        >
          <span
            className="producer-banner__badge"
            style={{
              background: producerState.isMissionComplete
                ? '#FDE047'
                : `color-mix(in srgb, ${mission.accentHex} 28%, #FFFDF7)`,
            }}
            aria-hidden="true"
          >
            {producerState.isMissionComplete ? '🎉' : mission.emoji}
          </span>

          {!producerState.isMissionComplete && (
            <div
              className="producer-banner__dots"
              aria-label={`Step ${producerState.currentStepIndex + 1} of ${mission.steps.length}`}
            >
              {mission.steps.map((step, idx) => {
                const isDone = idx < producerState.completedStepCount;
                const isCurrent = idx === producerState.currentStepIndex;
                return (
                  <span
                    key={step.id}
                    className={`producer-banner__dot ${
                      isDone ? 'is-done' : ''
                    } ${isCurrent ? 'is-current' : ''}`}
                    style={
                      isCurrent && !isDone
                        ? { background: mission.accentHex }
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}

          <div className="producer-banner__prompt" title={promptText}>
            {promptText}
          </div>

          <div className="producer-banner__actions">
            {producerState.isMissionComplete ? (
              nextMissionId && (
                <button
                  type="button"
                  className="chunky-btn chunky-btn--xs"
                  style={{ ['--btn-fill' as string]: '#4ADE80' }}
                  onClick={startNextMission}
                >
                  <span>Next Mission ▶</span>
                </button>
              )
            ) : (
              currentStep && (
                <button
                  type="button"
                  className={`chunky-btn chunky-btn--xs ${
                    hintOpen ? 'is-pressed' : ''
                  }`}
                  style={{ ['--btn-fill' as string]: '#FEF08A' }}
                  onClick={() => setHintOpen((o) => !o)}
                  aria-expanded={hintOpen}
                >
                  <span aria-hidden="true">💡</span>
                  <span>Hint</span>
                </button>
              )
            )}

            <button
              type="button"
              className="chunky-btn chunky-btn--xs"
              style={{
                width: 30,
                padding: 0,
                ['--btn-fill' as string]: '#FFFFFF',
              }}
              onClick={dismissMission}
              aria-label="Close Producer Mission"
              title="Close mission"
            >
              <X size={14} strokeWidth={3} />
            </button>
          </div>
        </div>

        {hintOpen && currentStep && !producerState.isMissionComplete && (
          <div className="producer-hint-drawer" role="note">
            <span aria-hidden="true">💡</span>
            <div>
              <strong>{mission.title}:</strong> {currentStep.hint}
            </div>
          </div>
        )}
      </div>

      {showConfetti && <ConfettiBurst />}
    </>
  );
}

function ConfettiBurst() {
  return (
    <div className="confetti-overlay" aria-hidden="true">
      {Array.from({ length: 36 }, (_, idx) => {
        const left = `${(idx * 2.8 + (idx % 3) * 1.4) % 98}%`;
        const delay = `${(idx % 9) * 0.07}s`;
        const dur = `${1.6 + (idx % 5) * 0.22}s`;
        const drift = `${((idx % 2 === 0 ? 1 : -1) * (25 + (idx % 4) * 18))}px`;
        const bg = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
        return (
          <span
            key={idx}
            className="confetti-piece"
            style={{
              left,
              background: bg,
              animationDelay: delay,
              ['--dur' as string]: dur,
              ['--drift' as string]: drift,
            }}
          />
        );
      })}
    </div>
  );
}
