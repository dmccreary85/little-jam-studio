import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  ALL_BAND_MEMBERS,
  BandMemberMeta,
  LOOP_BARS,
  STAGE_CURTAIN_URL,
  isMemberAudible,
  songHasContentForMember,
} from '../core/models';
import type { BandMember } from '../core/types';
import { useStudio } from '../state/StudioContext';

const LANTERN_COLORS = [
  '#FDE68A',
  '#FDBA74',
  '#86EFAC',
  '#FCA5A5',
  '#BAE6FD',
  '#FDE68A',
];

export function BandStage() {
  const {
    project,
    selectedMember,
    setSelectedMember,
    audioSnapshot,
    memberPulses,
    lastTriggeredSfx,
    toggleMuteMember,
    onboarding,
  } = useStudio();

  // Lightweight tick so bounce pulse classes settle smoothly after 220ms
  const [nowMs, setNowMs] = useState(() => performance.now());
  const [showGoFlash, setShowGoFlash] = useState(false);
  const prevCountInRef = useRef<number | null>(audioSnapshot.countInBeat);

  useEffect(() => {
    const anyRecent = ALL_BAND_MEMBERS.some(
      (m) => nowMs - (memberPulses[m] || 0) < 260
    );
    if (!anyRecent) return;
    const id = window.setTimeout(() => setNowMs(performance.now()), 180);
    return () => window.clearTimeout(id);
  }, [memberPulses, nowMs]);

  useEffect(() => {
    setNowMs(performance.now());
  }, [memberPulses]);

  // Flash "GO!" for 450ms right at beat 0 when countInBeat transitions 4 -> null while recording
  useEffect(() => {
    const prev = prevCountInRef.current;
    prevCountInRef.current = audioSnapshot.countInBeat;

    if (
      prev === 4 &&
      audioSnapshot.countInBeat === null &&
      audioSnapshot.recordingMember !== null
    ) {
      setShowGoFlash(true);
      const timer = window.setTimeout(() => setShowGoFlash(false), 450);
      return () => window.clearTimeout(timer);
    }

    if (audioSnapshot.recordingMember === null) {
      setShowGoFlash(false);
    }
  }, [audioSnapshot.countInBeat, audioSnapshot.recordingMember]);

  const activeCount = ALL_BAND_MEMBERS.filter((m) =>
    songHasContentForMember(project, m)
  ).length;

  const isShowtime = project.vibe === 'showtime';
  const isRecording = audioSnapshot.recordingMember !== null;
  const beatInBar = Math.floor(audioSnapshot.currentBeat) % 4;
  const activeBarIndex = audioSnapshot.currentBar; // 0..3

  const showFirstPlayHint =
    !onboarding.didPlay && !audioSnapshot.isPlaying && !isRecording;
  const showSwitchFriendBubble =
    onboarding.didPlay && !onboarding.didSwitch && !isRecording;

  return (
    <section
      className={`band-stage ${audioSnapshot.isPlaying ? 'is-playing' : ''} ${
        isRecording ? 'is-recording' : ''
      }`}
      aria-label="Little Jam Stage"
    >
      {/* 1. Stage Backdrop */}
      <div className="stage-backdrop-layer" aria-hidden="true">
        {isShowtime ? (
          <>
            <div className="stage-stars" />
            <div className="stage-spotlight stage-spotlight--left" />
            <div className="stage-spotlight stage-spotlight--right" />
          </>
        ) : (
          <>
            <div className="stage-cozy-sun" />
            <div className="stage-cozy-hills" />
            <div className="stage-cozy-garland">
              {LANTERN_COLORS.map((color, idx) => (
                <span
                  key={idx}
                  className="stage-cozy-lantern"
                  style={{
                    background: color,
                    animationDelay: `${idx * 0.35}s`,
                  }}
                />
              ))}
            </div>
          </>
        )}
        <div className="stage-floor" />
      </div>

      {/* 2. Spinning Disco Ball in Showtime when >=3 bandmates active */}
      {isShowtime && activeCount >= 3 && (
        <div className="stage-disco-ball" aria-hidden="true">
          <div className="stage-disco-ball__cord" />
          <div className="stage-disco-ball__orb" />
        </div>
      )}

      {/* 3. Curtain Frame (Showtime) or Warm Wooden Craft Frame (Cozy Craft) */}
      {isShowtime ? (
        <img
          src={STAGE_CURTAIN_URL}
          alt=""
          className="stage-curtain-img"
          aria-hidden="true"
        />
      ) : (
        <div className="stage-cozy-frame" aria-hidden="true" />
      )}

      {/* 4. Interactive Stage Content */}
      <div className="stage-content">
        {/* Top Ribbon */}
        <div className="stage-top-ribbon">
          <div className="stage-song-pill">
            <span className="stage-song-pill__title">{project.title}</span>
            {audioSnapshot.isPlaying && (
              <span className="stage-live-badge">LIVE</span>
            )}
          </div>

          {showFirstPlayHint && !lastTriggeredSfx && (
            <div className="stage-onboard-pill" role="note">
              👆 Tap a drum or press ▶ Play to hear the band!
            </div>
          )}

          {lastTriggeredSfx && (
            <div
              className="stage-sfx-popup"
              style={{ background: lastTriggeredSfx.accentColorHex }}
            >
              <span aria-hidden="true">{lastTriggeredSfx.emoji}</span>
              <span>{lastTriggeredSfx.displayName}</span>
            </div>
          )}
        </div>

        {/* 4 Bandmates */}
        <div className="stage-bandmates">
          {ALL_BAND_MEMBERS.map((memberId: BandMember) => {
            const meta = BandMemberMeta[memberId];
            const isSelected = selectedMember === memberId;
            const hasContent = songHasContentForMember(project, memberId);
            const isMuted = !isMemberAudible(project, memberId);
            const isRecordingThis = audioSnapshot.recordingMember === memberId;
            const recentlyPulsed =
              nowMs - (memberPulses[memberId] || 0) < 240;
            const isGrooving =
              audioSnapshot.isPlaying && hasContent && !isMuted;

            return (
              <div
                key={memberId}
                className={[
                  'bandmate-col',
                  isSelected ? 'is-selected' : '',
                  isMuted ? 'is-muted' : '',
                  isRecordingThis ? 'is-recording' : '',
                  recentlyPulsed ? 'is-bouncing' : '',
                  !isShowtime && isGrooving ? 'is-groove-sway' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ ['--member-accent' as string]: meta.accentColorHex }}
              >
                {showSwitchFriendBubble && memberId === 'bassBear' && (
                  <div className="bandmate-nudge-bubble" role="note">
                    👋 Tap a friend to switch!
                  </div>
                )}

                <button
                  type="button"
                  className="bandmate-hit-btn"
                  onClick={() => setSelectedMember(memberId)}
                  aria-label={`Select ${meta.displayName}`}
                  aria-pressed={isSelected}
                >
                  <span className="bandmate-ring" aria-hidden="true" />
                  <span className="bandmate-sprite-wrap">
                    <img
                      src={meta.spriteUrl}
                      alt={meta.displayName}
                      className="bandmate-sprite"
                      draggable={false}
                    />
                    {isShowtime && hasContent && !isMuted && (
                      <span className="bandmate-vip-star" aria-hidden="true">
                        ⭐
                      </span>
                    )}
                  </span>
                </button>

                <div className="bandmate-controls">
                  <button
                    type="button"
                    className={`bandmate-mute-btn ${isMuted ? 'is-muted' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleMuteMember(memberId);
                    }}
                    aria-label={
                      isMuted
                        ? `Unmute ${meta.displayName}`
                        : `Mute ${meta.displayName}`
                    }
                    aria-pressed={isMuted}
                    title={isMuted ? 'Unmute' : 'Mute'}
                  >
                    {isMuted ? (
                      <VolumeX size={13} strokeWidth={2.8} />
                    ) : (
                      <Volume2 size={13} strokeWidth={2.8} />
                    )}
                  </button>

                  <button
                    type="button"
                    className={`bandmate-name-pill ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    onClick={() => setSelectedMember(memberId)}
                  >
                    <span>{meta.shortName}</span>
                    <span
                      className={`bandmate-content-dot ${
                        hasContent && !isMuted ? 'is-active' : ''
                      } ${isGrooving && recentlyPulsed ? 'is-pulsing' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Unified 4-Bar Horizontal Progress Strip */}
        <div className="stage-bar-track" aria-label="4-bar loop progress">
          {Array.from({ length: LOOP_BARS }, (_, barIdx) => {
            const isCurrentBar =
              audioSnapshot.isPlaying &&
              audioSnapshot.countInBeat === null &&
              activeBarIndex === barIdx;
            return (
              <div
                key={barIdx}
                className={`stage-bar-seg ${isCurrentBar ? 'is-active' : ''}`}
              >
                <span className="stage-bar-seg__label">Bar {barIdx + 1}</span>
                <span className="stage-beat-dots" aria-hidden="true">
                  {[0, 1, 2, 3].map((dotIdx) => (
                    <span
                      key={dotIdx}
                      className={`stage-beat-dot ${
                        isCurrentBar && beatInBar === dotIdx ? 'is-lit' : ''
                      }`}
                    />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recording Pill Overlay */}
      {isRecording &&
        audioSnapshot.countInBeat === null &&
        audioSnapshot.recordingMember && (
          <div className="stage-rec-overlay" role="status">
            <span className="rec-blink-dot" aria-hidden="true" />
            <span>
              RECORDING 4 BARS ·{' '}
              {BandMemberMeta[
                audioSnapshot.recordingMember
              ].displayName.toUpperCase()}
            </span>
          </div>
        )}

      {/* Giant 1 - 2 - 3 - 4 Count-In Overlay + Beat-0 "GO!" Flash */}
      {(audioSnapshot.countInBeat !== null || showGoFlash) && (
        <div className="stage-countin-overlay" role="status" aria-live="polite">
          <div
            key={audioSnapshot.countInBeat ?? 'go'}
            className={`stage-countin-bubble ${
              audioSnapshot.countInBeat === null && showGoFlash
                ? 'stage-countin-bubble--go'
                : ''
            }`}
          >
            {audioSnapshot.countInBeat !== null
              ? String(audioSnapshot.countInBeat)
              : 'GO!'}
          </div>
        </div>
      )}
    </section>
  );
}
