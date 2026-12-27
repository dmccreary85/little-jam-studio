import { useMemo, useState } from 'react';
import { BandMemberMeta } from '../../core/models';
import {
  loadCompletedMissionIds,
  PRODUCER_MISSIONS,
} from '../../core/producerMissions';
import type { BandVibe, ProducerMissionId } from '../../core/types';

export interface ProducerLabViewProps {
  vibe: BandVibe;
  completedMissions?: ProducerMissionId[];
  onStartProducerMission?: (missionId: ProducerMissionId) => void;
}

export function ProducerLabView({
  completedMissions,
  onStartProducerMission,
}: ProducerLabViewProps) {
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const completedSet = useMemo(() => {
    const list = completedMissions ?? loadCompletedMissionIds();
    return new Set<ProducerMissionId>(list);
  }, [completedMissions]);

  const completedCount = PRODUCER_MISSIONS.filter((m) =>
    completedSet.has(m.id)
  ).length;

  return (
    <div className="pl-wrap">
      {/* Hero Header */}
      <div className="pr-panel pl-hero">
        <div className="pl-hero-left">
          <div className="pl-hero-icon" aria-hidden="true">
            🎛️
          </div>
          <div>
            <h3>Producer Lab</h3>
            <p>
              Guided studio mini-adventures — build beats &amp; songs step by
              step!
            </p>
          </div>
        </div>

        <span className="pl-progress-pill" aria-label="Completed missions count">
          <span>⭐</span>
          <span>
            {completedCount} / {PRODUCER_MISSIONS.length}
          </span>
          <span>
            {completedCount === PRODUCER_MISSIONS.length
              ? 'Master Producer!'
              : 'Completed'}
          </span>
        </span>
      </div>

      {fallbackNotice && (
        <div className="pr-mic-banner" role="status">
          <span>{fallbackNotice}</span>
          <button
            type="button"
            className="pr-banner-close"
            aria-label="Dismiss notice"
            onClick={() => setFallbackNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* 6 Producer Mission Cards */}
      <div className="pl-grid">
        {PRODUCER_MISSIONS.map((mission) => {
          const isCompleted = completedSet.has(mission.id);
          const starterMember = BandMemberMeta[mission.startingMember];

          return (
            <article key={mission.id} className="pr-chunky-card pl-card">
              <div className="pl-card-head">
                <div
                  className="pl-emoji-tile"
                  style={{ background: mission.accentHex }}
                  aria-hidden="true"
                >
                  {mission.emoji}
                </div>

                <div className="pl-card-meta">
                  <div className="pl-badge-row">
                    <span
                      className="pl-mission-num"
                      style={{
                        background: `${mission.accentHex}44`,
                      }}
                    >
                      MISSION {mission.number}
                    </span>

                    {isCompleted && (
                      <span className="pl-star-done" aria-label="Mission completed">
                        ⭐ ✓ Done
                      </span>
                    )}
                  </div>

                  <h4 className="pl-card-title">{mission.title}</h4>
                  <span className="pl-concept">{mission.conceptBadge}</span>
                </div>
              </div>

              <p className="pl-summary">{mission.producerSummary}</p>

              <div className="pl-steps-row">
                <div className="pl-steps-dots">
                  {mission.steps.map((step) => (
                    <span
                      key={step.id}
                      className="pl-step-pip"
                      style={{
                        background: isCompleted ? '#10B981' : mission.accentHex,
                      }}
                    />
                  ))}
                  <span>{mission.steps.length} hands-on steps</span>
                </div>

                <img
                  src={starterMember.spriteUrl}
                  alt={starterMember.displayName}
                  className="pl-member-mini"
                />
              </div>

              <button
                type="button"
                className="pr-btn pl-start-btn"
                style={{
                  background: isCompleted ? '#86EFAC' : mission.accentHex,
                  color: '#1E2338',
                }}
                onClick={() => {
                  if (onStartProducerMission) {
                    onStartProducerMission(mission.id);
                  } else {
                    setFallbackNotice(
                      `🎛️ Switch to the Studio tab to try "${mission.title}"!`
                    );
                  }
                }}
              >
                {isCompleted
                  ? '▶ Replay Mission in Studio'
                  : '▶ Start Mission in Studio'}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
