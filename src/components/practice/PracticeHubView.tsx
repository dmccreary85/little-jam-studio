import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type {
  IStudioAudioEngine,
  MicPitchEvent,
  MicPitchStatus,
} from '../../core/audioContract';
import { noteNameWithOctave } from '../../core/freePlayTheory';
import { BandMemberMeta } from '../../core/models';
import {
  ALL_BUILTIN_PRACTICE_SONGS,
  PRACTICE_LESSONS,
  PRACTICE_SONGS,
  PRO_PRACTICE_SONGS,
} from '../../core/practiceSongs';
import {
  loadCompletedMissionIds,
  PRODUCER_MISSIONS,
} from '../../core/producerMissions';
import { getPracticePalette, getStudioPalette } from '../../core/theme';
import type { BandVibe, ProducerMissionId, StudioTier } from '../../core/types';
import { CopyParrotView } from './CopyParrotView';
import { KeyboardExplorerView } from './KeyboardExplorerView';
import { ProducerLabView } from './ProducerLabView';
import { SongCoachView, type PracticeMicSignal } from './SongCoachView';
import './practice.css';

export interface PracticeHubViewProps {
  vibe: BandVibe;
  studioTier?: StudioTier;
  audioEngine: IStudioAudioEngine;
  completedMissions?: ProducerMissionId[];
  onStartProducerMission?: (missionId: ProducerMissionId) => void;
}

type PracticeScreen =
  | 'overview'
  | 'songCoach'
  | 'copyParrot'
  | 'explorer'
  | 'producerLab';

interface ConfettiPiece {
  id: string;
  leftPct: number;
  delayMs: number;
  dxPx: number;
  rotDeg: number;
  color: string;
}

const CONFETTI_COLORS = [
  '#FF595E',
  '#FFCA3A',
  '#34D399',
  '#38BDF8',
  '#C084FC',
  '#FF66B3',
] as const;

const ACTIVITY_TABS: ReadonlyArray<{
  id: Exclude<PracticeScreen, 'overview'>;
  emoji: string;
  label: string;
}> = [
  { id: 'songCoach', emoji: '🎵', label: 'Song Coach' },
  { id: 'copyParrot', emoji: '🦜', label: 'Copy Parrot' },
  { id: 'explorer', emoji: '🎹', label: 'Explorer' },
  { id: 'producerLab', emoji: '🎛️', label: 'Producer Lab' },
];

export function PracticeHubView({
  vibe,
  studioTier = 'little',
  audioEngine,
  completedMissions,
  onStartProducerMission,
}: PracticeHubViewProps) {
  const isPro = studioTier === 'pro';
  const builtinSongCount = isPro
    ? ALL_BUILTIN_PRACTICE_SONGS.length
    : PRACTICE_SONGS.length;
  const practicePalette = getPracticePalette(vibe);
  const studioPalette = getStudioPalette(vibe);

  const [screen, setScreen] = useState<PracticeScreen>('overview');
  const [showFingerNumbers, setShowFingerNumbers] = useState<boolean>(true);
  // Always forgive octave differences so kids succeed effortlessly on touch & mic
  const octaveForgiving = true;

  // Optional acoustic piano listener shared across keyboard activities
  const [micStatus, setMicStatus] = useState<MicPitchStatus>('off');
  const [micMessage, setMicMessage] = useState<string | null>(null);
  const [micDetectedNote, setMicDetectedNote] = useState<number | null>(null);
  const [micSignal, setMicSignal] = useState<PracticeMicSignal | null>(null);

  // Confetti burst overlay
  const [confettiPieces, setConfettiPieces] = useState<ConfettiPiece[]>([]);

  const micSuppressUntilRef = useRef<number>(0);
  const lastMicPitchRef = useRef<{ midi: number; at: number } | null>(null);
  const micSeqRef = useRef<number>(0);
  const confettiTimerRef = useRef<number | null>(null);

  const triggerConfetti = useCallback(() => {
    const burstId = Date.now();
    const pieces: ConfettiPiece[] = Array.from({ length: 28 }, (_, i) => ({
      id: `${burstId}-${i}`,
      leftPct: 6 + ((i * 3.3 + (i % 4) * 5) % 88),
      delayMs: (i % 7) * 55,
      dxPx: ((i % 2 === 0 ? 1 : -1) * (20 + (i % 5) * 18)),
      rotDeg: (i % 2 === 0 ? 1 : -1) * (220 + (i % 4) * 90),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    }));
    setConfettiPieces(pieces);
    if (confettiTimerRef.current !== null) {
      window.clearTimeout(confettiTimerRef.current);
    }
    confettiTimerRef.current = window.setTimeout(() => {
      setConfettiPieces([]);
      confettiTimerRef.current = null;
    }, 2200);
  }, []);

  const suppressMicBriefly = useCallback(() => {
    micSuppressUntilRef.current = performance.now() + 500;
  }, []);

  const handleToggleMicPitch = useCallback(async () => {
    if (micStatus === 'listening' || micStatus === 'starting') {
      audioEngine.stopMicPitchListener();
      setMicStatus('off');
      setMicMessage(null);
      setMicDetectedNote(null);
      lastMicPitchRef.current = null;
      return;
    }

    void audioEngine.unlock();
    setMicStatus('starting');
    setMicMessage('Starting microphone listener...');

    try {
      await audioEngine.startMicPitchListener(
        (event: MicPitchEvent) => {
          const now = performance.now();
          if (now < micSuppressUntilRef.current) return;
          if (!Number.isFinite(event.midiNote) || event.confidence < 0.58) return;

          const rounded = Math.min(127, Math.max(0, Math.round(event.midiNote)));
          const prev = lastMicPitchRef.current;

          // Debounce held acoustic notes so one singing tone doesn't fire 30 times/sec
          if (prev && prev.midi === rounded && now - prev.at < 420) {
            return;
          }
          lastMicPitchRef.current = { midi: rounded, at: now };
          setMicDetectedNote(rounded);

          const seq = ++micSeqRef.current;
          setMicSignal({ midiNote: rounded, seq });
        },
        (status, message) => {
          setMicStatus(status);
          if (status === 'listening') {
            setMicMessage(
              message ??
                '🎤 Listening to your piano! Play a real or toy keyboard, or sing notes near your microphone.'
            );
          } else if (status === 'off') {
            setMicMessage(null);
          } else {
            setMicMessage(
              message ??
                'Microphone listening is unavailable right now — tap keys or use your computer keyboard!'
            );
          }
        }
      );
    } catch {
      setMicStatus('unavailable');
      setMicMessage(
        'Could not open microphone — check browser mic permission or tap the rainbow keys!'
      );
    }
  }, [audioEngine, micStatus]);

  useEffect(() => {
    return () => {
      audioEngine.stopMicPitchListener();
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
      }
    };
  }, [audioEngine]);

  const completedMissionCount = useMemo(() => {
    const list = completedMissions ?? loadCompletedMissionIds();
    return new Set(list).size;
  }, [completedMissions]);

  const rootStyle = useMemo(
    () =>
      ({
        '--pr-bg-1': practicePalette.backgroundGradient[0],
        '--pr-bg-2': practicePalette.backgroundGradient[1],
        '--pr-bg-3': practicePalette.backgroundGradient[2],
        '--pr-panel': practicePalette.panelFill,
        '--pr-stroke': practicePalette.panelStroke,
        '--pr-lane': practicePalette.laneBackground,
        '--pr-text': practicePalette.primaryText,
        '--pr-muted': practicePalette.secondaryText,
        '--pr-accent': practicePalette.accent,
        '--pr-positive': practicePalette.positiveAccent,
        '--pr-glow': practicePalette.highlightGlow,
        '--pr-white-key': practicePalette.whiteKeyFill,
        '--pr-ink': studioPalette.ink,
        '--pr-card': studioPalette.cardSurface,
        '--pr-card-text': studioPalette.primaryText,
        '--pr-card-muted': studioPalette.secondaryText,
      }) as CSSProperties,
    [practicePalette, studioPalette]
  );

  const isKeyboardActivity =
    screen === 'songCoach' || screen === 'copyParrot' || screen === 'explorer';

  return (
    <div
      className="pr-root"
      data-vibe={vibe}
      data-tier={studioTier}
      style={rootStyle}
    >
      {/* Top Bar */}
      <div className="pr-topbar">
        <div className="pr-topbar-left">
          {screen === 'overview' ? (
            <h2 className="pr-hub-title">
              <span aria-hidden="true">🎓</span>
              <span>Practice Hub</span>
            </h2>
          ) : (
            <>
              <button
                type="button"
                className="pr-btn pr-btn-sm"
                onClick={() => setScreen('overview')}
              >
                ← Hub
              </button>
              <nav className="pr-nav-tabs" aria-label="Practice Activities">
                {ACTIVITY_TABS.map((tab) => {
                  const active = screen === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className={`pr-nav-tab${active ? ' is-active' : ''}`}
                      onClick={() => setScreen(tab.id)}
                    >
                      <span>{tab.emoji}</span>
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            </>
          )}
        </div>

        <div className="pr-topbar-right">
          {isKeyboardActivity && screen !== 'copyParrot' && (
            <button
              type="button"
              className={`pr-btn pr-btn-sm${showFingerNumbers ? ' pr-btn-glow is-active' : ''}`}
              onClick={() => setShowFingerNumbers((prev) => !prev)}
              title="Show suggested right-hand finger numbers (1–5)"
            >
              🖐️ 1–5
            </button>
          )}

          <button
            type="button"
            className={`pr-btn pr-btn-sm pr-mic-pill${
              micStatus === 'listening'
                ? ' is-listening is-active'
                : micStatus === 'permissionDenied' || micStatus === 'unavailable'
                  ? ' is-warning'
                  : ''
            }`}
            onClick={() => void handleToggleMicPitch()}
            aria-label={
              micStatus === 'listening'
                ? 'Stop listening to my piano'
                : 'Listen to My Piano'
            }
            title="Optional: play a real or toy piano, or sing notes near your microphone"
          >
            <span>🎤</span>
            <span>
              {micStatus === 'listening'
                ? micDetectedNote !== null
                  ? `Mic · ${noteNameWithOctave(micDetectedNote)}`
                  : 'Mic Live'
                : micStatus === 'starting'
                  ? 'Starting...'
                  : screen === 'overview'
                    ? 'Listen to My Piano'
                    : 'Mic'}
            </span>
          </button>
        </div>
      </div>

      {/* Optional Microphone Status Banner */}
      {micMessage && (
        <div
          className={`pr-mic-banner${
            micStatus === 'permissionDenied' || micStatus === 'unavailable'
              ? ' is-warn'
              : ''
          }`}
          role="status"
        >
          <span>{micMessage}</span>
          <button
            type="button"
            className="pr-banner-close"
            aria-label="Dismiss microphone status"
            onClick={() => setMicMessage(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* Overview: 4 Big Illustrated Activity Cards */}
      {screen === 'overview' && (
        <div className="pr-overview-wrap">
          <div className="pr-panel pr-overview-hero">
            <div>
              <h3>Ready to Jam &amp; Level Up? 🌟</h3>
              <p>
                Tap keys on screen, use your computer keyboard (A–K), or turn on
                optional 🎤 Listen to My Piano to play a real or toy keyboard!
              </p>
            </div>
          </div>

          <div className="pr-overview-grid">
            {/* 1. Song Coach */}
            <button
              type="button"
              className="pr-chunky-card pr-activity-card"
              onClick={() => setScreen('songCoach')}
            >
              <div className="pr-activity-top">
                <div
                  className="pr-activity-art"
                  style={{ background: '#FDE68A' }}
                >
                  <img
                    src={BandMemberMeta.synthUnicorn.spriteUrl}
                    alt="Synth Unicorn"
                  />
                </div>
                <div>
                  <span
                    className="pr-activity-badge"
                    style={{ background: '#FFCA3A' }}
                  >
                    {isPro
                      ? `🎵 ${builtinSongCount} Songs · 🏆 Pro`
                      : `🎵 ${builtinSongCount} Songs`}
                  </span>
                  <h3 className="pr-activity-title">
                    {isPro
                      ? `Song Coach · ${builtinSongCount} Songs (incl. ${PRO_PRACTICE_SONGS.length} Pro Classics)`
                      : `Song Coach · ${builtinSongCount} Songs`}
                  </h3>
                </div>
              </div>
              <p className="pr-activity-desc">
                {isPro
                  ? 'Play 24 built-in songs including 8 classical Pro challenges with live treble clef sheet music, timing accuracy, combo streaks & practice metronome!'
                  : 'Play along with falling rainbow notes, lyrics, and finger guides! Choose Wait for Me or Keep Going, or create and import your own custom songs.'}
              </p>
              <div className="pr-activity-footer">
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--pr-card-muted)' }}>
                  {isPro
                    ? '16 classics + 8 Pro Classics · Treble Staff & Timing Score'
                    : '16 classics + Custom Song Maker & MIDI import'}
                </span>
                <span
                  className="pr-activity-cta"
                  style={{ background: '#FFCA3A' }}
                >
                  ▶ Play Songs
                </span>
              </div>
            </button>

            {/* 2. Copy the Parrot */}
            <button
              type="button"
              className="pr-chunky-card pr-activity-card"
              onClick={() => setScreen('copyParrot')}
            >
              <div className="pr-activity-top">
                <div
                  className="pr-activity-art"
                  style={{ background: '#BAE6FD' }}
                >
                  <img
                    src={BandMemberMeta.sillyParrot.spriteUrl}
                    alt="Silly Parrot"
                  />
                </div>
                <div>
                  <span
                    className="pr-activity-badge"
                    style={{ background: '#38BDF8' }}
                  >
                    🦜 Ear Game
                  </span>
                  <h3 className="pr-activity-title">
                    Copy the Parrot · Ear Game
                  </h3>
                </div>
              </div>
              <p className="pr-activity-desc">
                Listen to Silly Parrot sing a catchy melody, watch the keys
                light up, and play it back across Starter, Groovy &amp;
                Superstar levels!
              </p>
              <div className="pr-activity-footer">
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--pr-card-muted)' }}>
                  3 friendly levels · Zero harsh buzzers
                </span>
                <span
                  className="pr-activity-cta"
                  style={{ background: '#38BDF8' }}
                >
                  ▶ Play Parrot
                </span>
              </div>
            </button>

            {/* 3. Keyboard Explorer */}
            <button
              type="button"
              className="pr-chunky-card pr-activity-card"
              onClick={() => setScreen('explorer')}
            >
              <div className="pr-activity-top">
                <div
                  className="pr-activity-art"
                  style={{ background: '#FED7AA' }}
                >
                  <img
                    src={BandMemberMeta.bassBear.spriteUrl}
                    alt="Bass Bear"
                  />
                </div>
                <div>
                  <span
                    className="pr-activity-badge"
                    style={{ background: '#F59E0B' }}
                  >
                    🎹 {PRACTICE_LESSONS.length} Lessons
                  </span>
                  <h3 className="pr-activity-title">
                    Keyboard Explorer · {PRACTICE_LESSONS.length} Lessons
                  </h3>
                </div>
              </div>
              <p className="pr-activity-desc">
                Spot the 2 Black Twins to find C-D-E, jump High &amp; Low, walk
                a 5-finger Bouncy Rhythm, and light up the band with Magic
                Chords!
              </p>
              <div className="pr-activity-footer">
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--pr-card-muted)' }}>
                  Guided hands-on lessons for kids
                </span>
                <span
                  className="pr-activity-cta"
                  style={{ background: '#F59E0B' }}
                >
                  ▶ Explore Keys
                </span>
              </div>
            </button>

            {/* 4. Producer Lab */}
            <button
              type="button"
              className="pr-chunky-card pr-activity-card"
              onClick={() => setScreen('producerLab')}
            >
              <div className="pr-activity-top">
                <div
                  className="pr-activity-art"
                  style={{ background: '#BBF7D0' }}
                >
                  <img
                    src={BandMemberMeta.dinoDrummer.spriteUrl}
                    alt="Dino Drummer"
                  />
                </div>
                <div>
                  <span
                    className="pr-activity-badge"
                    style={{ background: '#34D399' }}
                  >
                    🎛️ {PRODUCER_MISSIONS.length} Missions
                    {completedMissionCount > 0
                      ? ` · ⭐ ${completedMissionCount}/${PRODUCER_MISSIONS.length}`
                      : ''}
                  </span>
                  <h3 className="pr-activity-title">
                    Producer Lab · {PRODUCER_MISSIONS.length} Missions
                  </h3>
                </div>
              </div>
              <p className="pr-activity-desc">
                Jump into the live Studio for real producer missions: backbeats,
                bass grooves, multi-track melodies, mixing drops &amp; sampling!
              </p>
              <div className="pr-activity-footer">
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--pr-card-muted)' }}>
                  All 6 missions unlocked right away
                </span>
                <span
                  className="pr-activity-cta"
                  style={{ background: '#34D399' }}
                >
                  ▶ Open Lab
                </span>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Active Activity Stage */}
      {screen === 'songCoach' && (
        <SongCoachView
          vibe={vibe}
          studioTier={studioTier}
          audioEngine={audioEngine}
          showFingerNumbers={showFingerNumbers}
          octaveForgiving={octaveForgiving}
          micSignal={micSignal}
          onUserKeyTap={suppressMicBriefly}
          onCelebrate={triggerConfetti}
        />
      )}

      {screen === 'copyParrot' && (
        <CopyParrotView
          vibe={vibe}
          audioEngine={audioEngine}
          octaveForgiving={octaveForgiving}
          micSignal={micSignal}
          onUserKeyTap={suppressMicBriefly}
          onCelebrate={triggerConfetti}
        />
      )}

      {screen === 'explorer' && (
        <KeyboardExplorerView
          vibe={vibe}
          audioEngine={audioEngine}
          showFingerNumbers={showFingerNumbers}
          octaveForgiving={octaveForgiving}
          micSignal={micSignal}
          onUserKeyTap={suppressMicBriefly}
          onCelebrate={triggerConfetti}
        />
      )}

      {screen === 'producerLab' && (
        <ProducerLabView
          vibe={vibe}
          completedMissions={completedMissions}
          onStartProducerMission={onStartProducerMission}
        />
      )}

      {/* Celebratory Confetti Burst Overlay */}
      {confettiPieces.length > 0 && (
        <div className="pr-confetti-layer" aria-hidden="true">
          {confettiPieces.map((p) => (
            <span
              key={p.id}
              className="pr-confetti-piece"
              style={
                {
                  left: `${p.leftPct.toFixed(1)}%`,
                  background: p.color,
                  animationDelay: `${p.delayMs}ms`,
                  '--confetti-dx': `${p.dxPx}px`,
                  '--confetti-rot': `${p.rotDeg}deg`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
