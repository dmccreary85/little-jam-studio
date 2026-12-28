import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, Play, Square } from 'lucide-react';
import { BPM_MAX, BPM_MIN, songIsEmpty } from '../core/models';
import type { AppTab, BandVibe, StudioTier } from '../core/types';
import { useStudio } from '../state/StudioContext';
import '../styles/pro-studio.css';

export function TopTransportBar() {
  const {
    activeTab,
    setActiveTab,
    studioTier,
    setStudioTier,
    project,
    audioSnapshot,
    onboarding,
    togglePlayback,
    toggleMetronomeAction,
    setBpm,
    setVibe,
    newBlankSong,
    openSongsModal,
    openSaveModal,
    openHelpModal,
  } = useStudio();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const isCompactWidth = viewportWidth <= 720;
  const useCompactVibe =
    viewportWidth <= 1180 || (studioTier === 'pro' && viewportWidth <= 1360);

  const supportsFullscreen =
    typeof document !== 'undefined' &&
    typeof document.documentElement?.requestFullscreen === 'function';

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    const onFsChange = () =>
      setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    if (!confirmNewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setConfirmNewOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmNewOpen]);

  const toggleFullscreen = () => {
    if (!supportsFullscreen) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  const handleNewClick = () => {
    if (songIsEmpty(project)) {
      newBlankSong();
    } else {
      setConfirmNewOpen(true);
    }
  };

  const renderModeSwitcher = () => {
    const tabs: Array<{
      id: AppTab;
      emoji: string;
      label: string;
      color: string;
    }> = [
      {
        id: 'studio',
        emoji: '🎸',
        label: 'Studio',
        color: '#0EA5E9',
      },
      {
        id: 'freePlay',
        emoji: '🎹',
        label: 'Free Play',
        color: '#8B5CF6',
      },
      {
        id: 'practice',
        emoji: '🎓',
        label: 'Practice',
        color: '#EC4899',
      },
    ];

    return (
      <nav className="chunky-pill-group" aria-label="Workspace mode">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`chunky-seg-btn ${active ? 'is-active' : ''}`}
              style={active ? { background: tab.color } : undefined}
              aria-current={active ? 'page' : undefined}
            >
              <span aria-hidden="true">{tab.emoji}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    );
  };

  const shouldPulsePlay = !onboarding.didPlay && !audioSnapshot.isPlaying;

  const renderPlayButton = () => (
    <button
      type="button"
      onClick={togglePlayback}
      className={`chunky-btn transport-play-btn ${
        shouldPulsePlay ? 'is-onboard-pulse' : ''
      }`}
      style={{
        ['--btn-fill' as string]: audioSnapshot.isPlaying
          ? '#FF6B6B'
          : '#4ADE80',
        ['--btn-fg' as string]: audioSnapshot.isPlaying
          ? '#FFFFFF'
          : 'var(--ink)',
      }}
      aria-label={audioSnapshot.isPlaying ? 'Stop playback' : 'Play loop'}
    >
      {audioSnapshot.isPlaying ? (
        <Square size={15} fill="currentColor" strokeWidth={2.5} />
      ) : (
        <Play size={15} fill="currentColor" strokeWidth={2.5} />
      )}
      <span>{audioSnapshot.isPlaying ? 'Stop' : 'Play'}</span>
    </button>
  );

  const renderNewButton = () => (
    <button
      type="button"
      onClick={handleNewClick}
      className="chunky-btn transport-action-btn"
      style={{ ['--btn-fill' as string]: '#FEF08A' }}
      title="Start a brand new blank song"
    >
      <span aria-hidden="true">✨</span>
      <span>New</span>
    </button>
  );

  const renderSongsButton = () => (
    <button
      type="button"
      onClick={openSongsModal}
      className="chunky-btn transport-action-btn"
      style={{ ['--btn-fill' as string]: '#E9D5FF' }}
    >
      <span aria-hidden="true">🎵</span>
      <span>Songs</span>
    </button>
  );

  const renderSaveButton = () => (
    <button
      type="button"
      onClick={openSaveModal}
      className="chunky-btn transport-action-btn"
      style={{ ['--btn-fill' as string]: '#7DD3FC' }}
    >
      <span aria-hidden="true">💾</span>
      <span>Save</span>
    </button>
  );

  const renderBpmStepper = () => {
    const bpmVal = Math.round(project.bpm);
    return (
      <div className="bpm-stepper" role="group" aria-label="Song speed">
        <button
          type="button"
          className="bpm-step-btn"
          onClick={() => setBpm(project.bpm - 5)}
          disabled={bpmVal <= BPM_MIN}
          aria-label="Slower"
          title="Slower"
        >
          <span aria-hidden="true">🐢 −</span>
        </button>
        <div className="bpm-readout">
          <span className="bpm-readout__value">{bpmVal}</span>
          <span className="bpm-readout__label">SPEED</span>
        </div>
        <button
          type="button"
          className="bpm-step-btn"
          onClick={() => setBpm(project.bpm + 5)}
          disabled={bpmVal >= BPM_MAX}
          aria-label="Faster"
          title="Faster"
        >
          <span aria-hidden="true">+ 🐇</span>
        </button>
      </div>
    );
  };

  const renderTierToggle = () => {
    const options: Array<{
      id: StudioTier;
      emoji: string;
      label: string;
      btnTitle: string;
    }> = [
      {
        id: 'little',
        emoji: '🧸',
        label: 'Little',
        btnTitle: 'Little Jam (Ages 4–6)',
      },
      {
        id: 'pro',
        emoji: '🎛️',
        label: 'Pro',
        btnTitle: 'Pro Jam (Ages 7–10)',
      },
    ];

    return (
      <div
        className="chunky-pill-group tier-pill-group"
        role="group"
        aria-label="Age mode"
        title="Little Jam (Ages 4–6) / Pro Jam (Ages 7–10)"
      >
        {options.map((opt) => {
          const active = studioTier === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStudioTier(opt.id)}
              className={`chunky-seg-btn tier-seg-btn tier-seg-btn--${opt.id} ${
                active
                  ? opt.id === 'pro'
                    ? 'is-active'
                    : 'is-active-dark-text'
                  : ''
              }`}
              aria-pressed={active}
              title={opt.btnTitle}
            >
              <span aria-hidden="true">{opt.emoji}</span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderMetronomeButton = () => {
    if (studioTier !== 'pro' || activeTab !== 'studio') return null;
    const enabled = Boolean(project.metronomeEnabled);
    return (
      <button
        type="button"
        onClick={toggleMetronomeAction}
        className={`chunky-btn transport-metronome-btn ${
          enabled ? 'is-metronome-on' : ''
        }`}
        aria-pressed={enabled}
        aria-label="Metronome click"
        title={enabled ? 'Metronome Click: ON' : 'Metronome Click: OFF'}
      >
        <span aria-hidden="true">🥁</span>
        <span>Click</span>
        <span className="transport-metronome-dot" aria-hidden="true" />
      </button>
    );
  };

  const renderVibeToggle = (iconOnly: boolean) => {
    const options: Array<{ id: BandVibe; emoji: string; label: string }> = [
      { id: 'showtime', emoji: '🎭', label: 'Showtime' },
      { id: 'cozyCraft', emoji: '🌿', label: 'Cozy' },
    ];
    return (
      <div className="chunky-pill-group" role="group" aria-label="Studio vibe">
        {options.map((opt) => {
          const active = project.vibe === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setVibe(opt.id)}
              className={`chunky-seg-btn ${
                active
                  ? opt.id === 'showtime'
                    ? 'is-active'
                    : 'is-active-dark-text'
                  : ''
              }`}
              style={
                active
                  ? {
                      background:
                        opt.id === 'showtime' ? '#7C3AED' : '#FCD34D',
                    }
                  : undefined
              }
              aria-pressed={active}
              aria-label={iconOnly ? opt.label : undefined}
              title={opt.label}
            >
              <span aria-hidden="true">{opt.emoji}</span>
              {!iconOnly && <span>{opt.label}</span>}
            </button>
          );
        })}
      </div>
    );
  };

  const renderHelpBtn = () => (
    <button
      type="button"
      onClick={openHelpModal}
      className="chunky-btn transport-icon-btn"
      style={{ ['--btn-fill' as string]: '#FEF08A' }}
      aria-label="Help and sound check"
      title="Help & Sound Check"
    >
      <span style={{ fontSize: '1.05rem', fontWeight: 900 }}>?</span>
    </button>
  );

  const renderFullscreenBtn = () => {
    if (!supportsFullscreen) return null;
    return (
      <button
        type="button"
        onClick={toggleFullscreen}
        className="chunky-btn transport-icon-btn"
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      >
        {isFullscreen ? (
          <Minimize2 size={isCompactWidth ? 15 : 17} strokeWidth={2.6} />
        ) : (
          <Maximize2 size={isCompactWidth ? 15 : 17} strokeWidth={2.6} />
        )}
      </button>
    );
  };

  return (
    <>
      <header className="transport-bar">
        {isCompactWidth ? (
          <>
            <div className="transport-row-mobile transport-row-mobile--wrap">
              {renderModeSwitcher()}
              {renderTierToggle()}
            </div>

            {activeTab === 'studio' ? (
              <div className="transport-row-mobile transport-row-mobile--wrap">
                <div className="transport-group">
                  {renderPlayButton()}
                  {renderMetronomeButton()}
                  {renderBpmStepper()}
                  {renderSaveButton()}
                </div>
                <div className="transport-group">
                  {renderNewButton()}
                  {renderSongsButton()}
                  {renderVibeToggle(true)}
                  {renderHelpBtn()}
                  {renderFullscreenBtn()}
                </div>
              </div>
            ) : (
              <div className="transport-row-mobile transport-row-mobile--wrap">
                <div className="transport-group">
                  {renderVibeToggle(false)}
                </div>
                <div className="transport-group">
                  {renderHelpBtn()}
                  {renderFullscreenBtn()}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="transport-group">
              {renderModeSwitcher()}
              {renderTierToggle()}
            </div>

            {activeTab === 'studio' && (
              <div className="transport-group transport-group--center">
                {renderNewButton()}
                {renderSongsButton()}
                {renderPlayButton()}
                {renderMetronomeButton()}
                {renderBpmStepper()}
                {renderSaveButton()}
              </div>
            )}

            <div className="transport-group transport-group--right">
              {renderVibeToggle(useCompactVibe)}
              {renderHelpBtn()}
              {renderFullscreenBtn()}
            </div>
          </>
        )}
      </header>

      {confirmNewOpen && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-new-title"
          onClick={() => setConfirmNewOpen(false)}
        >
          <div
            className="studio-modal"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="studio-modal__header">
              <h2 id="confirm-new-title" className="studio-modal__title">
                <span>✨</span> Start a brand new song?
              </h2>
            </div>
            <div className="studio-modal__body">
              <p style={{ margin: 0, fontWeight: 700, color: '#535A7A' }}>
                This clears all 4 bandmates so you can build a fresh song from
                scratch.
              </p>
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  justifyContent: 'flex-end',
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  className="chunky-btn"
                  onClick={() => setConfirmNewOpen(false)}
                >
                  Keep Current Song
                </button>
                <button
                  type="button"
                  className="chunky-btn"
                  style={{
                    ['--btn-fill' as string]: '#FF5E7E',
                    ['--btn-fg' as string]: '#FFFFFF',
                  }}
                  onClick={() => {
                    setConfirmNewOpen(false);
                    newBlankSong();
                  }}
                >
                  ✨ Start Blank Song
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
