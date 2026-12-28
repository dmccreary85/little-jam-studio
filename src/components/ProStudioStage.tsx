import { useEffect, useMemo, useRef, useState } from 'react';
import { BandStage } from './BandStage';
import { getParrotTriggerBeats } from '../audio/ParrotMixer';
import type { IStudioAudioEngine } from '../core/audioContract';
import {
  ALL_BAND_MEMBERS,
  ALL_DRUM_LANES,
  BandMemberMeta,
  DrumLaneMeta,
  LOOP_BARS,
  ParrotVoiceFXMeta,
  TOTAL_LOOP_BEATS,
  getActiveDrumPattern16,
  getDrumResolution,
  getMemberVolume,
  hasSectionBContent,
  isMemberAudible,
  wrappedBeat,
} from '../core/models';
import type { BandMember, BandVibe, NoteEvent, SongSectionId } from '../core/types';
import { useStudio } from '../state/StudioContext';
import '../styles/pro-studio.css';

type ProStageViewMode = 'daw' | 'stage';
type VisualizerMode = 'bars' | 'wave';

const PRO_TRACK_LABELS: Record<BandMember, string> = {
  dinoDrummer: 'Dino Drums',
  bassBear: 'Bass Bear',
  synthUnicorn: 'Synth Unicorn',
  sillyParrot: 'Silly Parrot',
};

const PRO_EMPTY_HINTS: Record<BandMember, string> = {
  dinoDrummer: 'Tap beats on Dino Drums below',
  bassBear: 'Tap Bass Bear to lay down a groove',
  synthUnicorn: 'Tap Synth Unicorn to add a melody',
  sillyParrot: 'Tap Silly Parrot to drop a voice clip',
};

const PARROT_CLIP_COLORS = [
  '#38BDF8',
  '#2DD4BF',
  '#A78BFA',
  '#F472B6',
  '#FB923C',
  '#4ADE80',
];

const VIZ_BAR_COLORS = [
  '#FF595E',
  '#FF7058',
  '#FF924C',
  '#FFB042',
  '#FFCA3A',
  '#D4E142',
  '#8AC926',
  '#34D399',
  '#2DD4BF',
  '#38BDF8',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#C084FC',
  '#EC4899',
  '#FF66B3',
  '#FF5E7E',
];

const VIZ_BAR_COUNT = 24;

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

function getPitchBounds(
  member: 'bassBear' | 'synthUnicorn',
  notes: NoteEvent[]
): { minMidi: number; maxMidi: number } {
  let minMidi = member === 'bassBear' ? 36 : 60;
  let maxMidi = member === 'bassBear' ? 48 : 72;
  for (const n of notes) {
    if (n.midiNote < minMidi) minMidi = n.midiNote;
    if (n.midiNote > maxMidi) maxMidi = n.midiNote;
  }
  if (maxMidi - minMidi < 12) {
    maxMidi = minMidi + 12;
  }
  return { minMidi, maxMidi };
}

interface ProAudioVisualizerProps {
  audioEngine: IStudioAudioEngine;
  isPlaying: boolean;
  vibe: BandVibe;
}

function ProAudioVisualizer({
  audioEngine,
  isPlaying,
  vibe,
}: ProAudioVisualizerProps) {
  const [vizMode, setVizMode] = useState<VisualizerMode>('bars');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<VisualizerMode>(vizMode);
  modeRef.current = vizMode;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const vibeRef = useRef(vibe);
  vibeRef.current = vibe;

  const freqBufRef = useRef<Uint8Array<ArrayBuffer>>(
    new Uint8Array(new ArrayBuffer(128))
  );
  const waveBufRef = useRef<Uint8Array<ArrayBuffer>>(
    new Uint8Array(new ArrayBuffer(128))
  );
  const smoothBarsRef = useRef<Float32Array>(new Float32Array(VIZ_BAR_COUNT));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId: number | null = null;
    let isDocVisible =
      typeof document === 'undefined' ||
      document.visibilityState !== 'hidden';
    let isInViewport = true;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const drawFrame = (nowMs: number) => {
      const el = canvasRef.current;
      if (!el) return;

      let ctx: CanvasRenderingContext2D | null = null;
      try {
        ctx = el.getContext('2d');
      } catch {
        ctx = null;
      }
      if (!ctx) return;

      const cssW = Math.max(110, el.clientWidth || 152);
      const cssH = Math.max(24, el.clientHeight || 28);
      const dpr =
        typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, 2)
          : 1;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (el.width !== targetW || el.height !== targetH) {
        el.width = targetW;
        el.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clean dark studio screen backdrop
      ctx.fillStyle = vibeRef.current === 'cozyCraft' ? '#261D17' : '#080C20';
      ctx.fillRect(0, 0, cssW, cssH);

      // Subtle horizontal guide line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cssH * 0.5);
      ctx.lineTo(cssW, cssH * 0.5);
      ctx.stroke();

      const tSec = nowMs * 0.001;

      if (modeRef.current === 'bars') {
        const freqBuf = freqBufRef.current;
        const smooth = smoothBarsRef.current;
        const gotLive = audioEngine.getFrequencyData?.(freqBuf) ?? false;
        let maxBin = 0;
        if (gotLive) {
          for (let i = 0; i < 48; i++) {
            if (freqBuf[i] > maxBin) maxBin = freqBuf[i];
          }
        }
        const hasSignal = gotLive && maxBin > 2;

        const gap = 2;
        const padX = 4;
        const padY = 3;
        const usableW = cssW - padX * 2;
        const usableH = cssH - padY * 2;
        const barW = Math.max(2, (usableW - gap * (VIZ_BAR_COUNT - 1)) / VIZ_BAR_COUNT);

        for (let i = 0; i < VIZ_BAR_COUNT; i++) {
          let targetNorm: number;
          if (hasSignal) {
            const binStart = Math.min(freqBuf.length - 1, 1 + i * 2);
            const binNext = Math.min(freqBuf.length - 1, binStart + 1);
            const raw = (freqBuf[binStart] + freqBuf[binNext]) / (2 * 255);
            targetNorm = Math.min(1, Math.pow(raw, 0.85) * 1.18);
          } else if (prefersReducedMotion && !isPlayingRef.current) {
            targetNorm = 0.14;
          } else {
            const waveA = 0.5 + 0.5 * Math.sin(tSec * 2.3 + i * 0.44);
            const waveB = 0.5 + 0.5 * Math.cos(tSec * 1.5 - i * 0.28);
            const base = isPlayingRef.current ? 0.18 : 0.09;
            const amp = isPlayingRef.current ? 0.34 : 0.14;
            targetNorm = base + amp * waveA * (0.55 + 0.45 * waveB);
          }

          const nextVal =
            targetNorm > smooth[i]
              ? smooth[i] * 0.35 + targetNorm * 0.65
              : smooth[i] * 0.82 + targetNorm * 0.18;
          smooth[i] = nextVal;

          const h = Math.max(3, nextVal * usableH);
          const x = padX + i * (barW + gap);
          const y = cssH - padY - h;
          const colorIdx = Math.floor(
            (i / VIZ_BAR_COUNT) * VIZ_BAR_COLORS.length
          );
          ctx.fillStyle = VIZ_BAR_COLORS[colorIdx] ?? '#38BDF8';
          ctx.fillRect(x, y, barW, h);

          // Crisp neon cap highlight
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.fillRect(x, y, barW, Math.min(2, h));
        }
      } else {
        const waveBuf = waveBufRef.current;
        const gotLive = audioEngine.getTimeDomainData?.(waveBuf) ?? false;
        let maxDev = 0;
        if (gotLive) {
          for (let i = 0; i < waveBuf.length; i++) {
            const d = Math.abs(waveBuf[i] - 128);
            if (d > maxDev) maxDev = d;
          }
        }
        const hasSignal = gotLive && maxDev > 1.5;

        const grad = ctx.createLinearGradient(0, 0, cssW, 0);
        if (vibeRef.current === 'cozyCraft') {
          grad.addColorStop(0, '#FDE047');
          grad.addColorStop(0.5, '#FB923C');
          grad.addColorStop(1, '#34D399');
        } else {
          grad.addColorStop(0, '#38BDF8');
          grad.addColorStop(0.5, '#C084FC');
          grad.addColorStop(1, '#FF5E7E');
        }

        const sampleCount = 64;
        const padX = 4;
        const usableW = cssW - padX * 2;
        const midY = cssH * 0.5;
        const ampY = cssH * 0.38;

        ctx.beginPath();
        for (let i = 0; i < sampleCount; i++) {
          const x = padX + (i / (sampleCount - 1)) * usableW;
          let norm = 0;
          if (hasSignal) {
            const idx = Math.floor((i / sampleCount) * waveBuf.length);
            norm = (waveBuf[idx] - 128) / 128;
          } else if (prefersReducedMotion && !isPlayingRef.current) {
            norm = 0;
          } else {
            const phase = (i / sampleCount) * Math.PI * 4 + tSec * 3.4;
            const env = Math.sin((i / (sampleCount - 1)) * Math.PI);
            const idleScale = isPlayingRef.current ? 0.52 : 0.24;
            norm = Math.sin(phase) * env * idleScale;
          }
          const y = midY + norm * ampY;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        // Outer soft glow pass
        ctx.strokeStyle =
          vibeRef.current === 'cozyCraft'
            ? 'rgba(253, 224, 71, 0.35)'
            : 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Sharp core trace
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    };

    const scheduleNext = () => {
      if (!isDocVisible || !isInViewport) {
        rafId = null;
        return;
      }
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        return;
      }
      rafId = window.requestAnimationFrame((ts) => {
        drawFrame(ts);
        scheduleNext();
      });
    };

    const startLoop = () => {
      if (rafId !== null) return;
      drawFrame(typeof performance !== 'undefined' ? performance.now() : 0);
      scheduleNext();
    };

    const stopLoop = () => {
      if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      rafId = null;
    };

    const onVisChange = () => {
      isDocVisible = document.visibilityState !== 'hidden';
      if (isDocVisible && isInViewport) {
        startLoop();
      } else {
        stopLoop();
      }
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isInViewport = entry ? entry.isIntersecting : true;
          if (isDocVisible && isInViewport) {
            startLoop();
          } else {
            stopLoop();
          }
        },
        { threshold: 0.01 }
      );
      observer.observe(canvas);
    }

    document.addEventListener('visibilitychange', onVisChange);
    startLoop();

    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisChange);
      observer?.disconnect();
    };
  }, [audioEngine]);

  return (
    <div className="pro-viz-wrap" aria-label="Live audio visualizer">
      <canvas
        ref={canvasRef}
        className="pro-viz-canvas"
        width={152}
        height={28}
        aria-hidden="true"
      />
      <div
        className="pro-viz-toggle"
        role="group"
        aria-label="Visualizer style"
      >
        <button
          type="button"
          className={`pro-viz-toggle__btn ${vizMode === 'bars' ? 'is-active' : ''}`}
          aria-pressed={vizMode === 'bars'}
          onClick={() => setVizMode('bars')}
          title="Rainbow spectrum bars"
        >
          Bars
        </button>
        <button
          type="button"
          className={`pro-viz-toggle__btn ${vizMode === 'wave' ? 'is-active' : ''}`}
          aria-pressed={vizMode === 'wave'}
          onClick={() => setVizMode('wave')}
          title="Glowing oscilloscope wave"
        >
          Wave
        </button>
      </div>
    </div>
  );
}

export function ProStudioStage() {
  const {
    project,
    selectedMember,
    setSelectedMember,
    audioEngine,
    audioSnapshot,
    memberPulses,
    lastTriggeredSfx,
    toggleMuteMember,
    toggleSoloMember,
    setMemberVolumeAction,
    switchSectionAction,
    duplicateAToBAction,
    toggleSectionChainAction,
    toggleMetronomeAction,
    openTrackEditor,
  } = useStudio();

  const [viewMode, setViewMode] = useState<ProStageViewMode>('daw');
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

  const editingSection: SongSectionId =
    project.activeSection === 'B' ? 'B' : 'A';
  const isChainAB = project.sectionPlayback === 'chainAB';
  const hasB = hasSectionBContent(project);
  const isPlayingLive =
    audioSnapshot.isPlaying && audioSnapshot.countInBeat === null;
  const livePlayingSection: SongSectionId | null = isPlayingLive
    ? (audioSnapshot.activePlaybackSection ?? editingSection)
    : null;
  const isRecording = audioSnapshot.recordingMember !== null;

  const beatInBar = Math.floor(audioSnapshot.currentBeat) % 4;
  const activeBarIndex = audioSnapshot.currentBar;
  const playheadBeat = wrappedBeat(audioSnapshot.currentBeat);
  const playheadPct = (playheadBeat / TOTAL_LOOP_BEATS) * 100;
  const smoothPlayhead = playheadBeat >= 0.4;

  const drumResolution = getDrumResolution(project);
  const activeDrumPattern = useMemo(
    () =>
      drumResolution === 16
        ? getActiveDrumPattern16(project)
        : project.drumPattern,
    [drumResolution, project]
  );

  const bassBounds = useMemo(
    () => getPitchBounds('bassBear', project.bassNotes),
    [project.bassNotes]
  );
  const synthBounds = useMemo(
    () => getPitchBounds('synthUnicorn', project.synthNotes),
    [project.synthNotes]
  );

  const bassLayerMap = useMemo(
    () => new Map(project.bassLayers.map((l) => [l.id, l])),
    [project.bassLayers]
  );
  const synthLayerMap = useMemo(
    () => new Map(project.synthLayers.map((l) => [l.id, l])),
    [project.synthLayers]
  );

  const handleQuickEdit = (memberId: BandMember) => {
    setSelectedMember(memberId);
    if (memberId === 'dinoDrummer') {
      const drumDeck = document.querySelector<HTMLElement>(
        '[aria-label="Dino Drummer Deck"]'
      );
      drumDeck?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    } else {
      openTrackEditor(memberId);
    }
  };

  const renderTimelineContent = (memberId: BandMember) => {
    if (memberId === 'dinoDrummer') {
      const stepsPerBar = drumResolution;
      const totalSteps = LOOP_BARS * stepsPerBar;
      const hasAnyHit = ALL_DRUM_LANES.some((lane) =>
        activeDrumPattern[lane].some(Boolean)
      );

      if (!hasAnyHit) {
        return (
          <>
            <span className="pro-lane__tag">{drumResolution}-step</span>
            <div className="pro-lane__empty">{PRO_EMPTY_HINTS.dinoDrummer}</div>
          </>
        );
      }

      return (
        <>
          <span className="pro-lane__tag">{drumResolution}-step</span>
          <div className="pro-drum-layer" aria-hidden="true">
            {ALL_DRUM_LANES.map((lane) => {
              const laneMeta = DrumLaneMeta[lane];
              const row = activeDrumPattern[lane];
              return (
                <div key={lane} className="pro-drum-subrow">
                  {Array.from({ length: LOOP_BARS }, (_, bar) =>
                    row.map((active, step) => {
                      if (!active) return null;
                      const globalStep = bar * stepsPerBar + step;
                      const centerPct = ((globalStep + 0.5) / totalSteps) * 100;
                      const isHitNow =
                        isPlayingLive &&
                        activeBarIndex === bar &&
                        audioSnapshot.currentStep === step;
                      return (
                        <span
                          key={`${bar}-${step}`}
                          className={`pro-drum-dot ${
                            drumResolution === 16 ? 'is-16' : 'is-8'
                          } ${isHitNow ? 'is-hit-now' : ''}`}
                          style={{
                            left: `${centerPct}%`,
                            width: `${Math.max(1.1, (0.72 / totalSteps) * 100)}%`,
                            background: laneMeta.accentColorHex,
                            ['--dot-color' as string]: laneMeta.accentColorHex,
                          }}
                        />
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </>
      );
    }

    if (memberId === 'bassBear' || memberId === 'synthUnicorn') {
      const notes =
        memberId === 'bassBear' ? project.bassNotes : project.synthNotes;
      if (notes.length === 0) {
        return (
          <div className="pro-lane__empty">{PRO_EMPTY_HINTS[memberId]}</div>
        );
      }

      const bounds = memberId === 'bassBear' ? bassBounds : synthBounds;
      const layerMap = memberId === 'bassBear' ? bassLayerMap : synthLayerMap;
      const span = Math.max(12, bounds.maxMidi - bounds.minMidi);
      const fallbackColor = BandMemberMeta[memberId].accentColorHex;

      return (
        <div className="pro-notes-layer" aria-hidden="true">
          {notes.map((note) => {
            const layer = note.layerID ? layerMap.get(note.layerID) : undefined;
            const color = layer?.colorHex ?? fallbackColor;
            const isLayerMuted = Boolean(layer?.isMuted);
            const normY = (bounds.maxMidi - note.midiNote) / span;
            const topPct = 10 + Math.min(1, Math.max(0, normY)) * 72;
            const segments = wrappedNoteSegments(
              note.startBeat,
              note.durationBeats
            );

            return segments.map((seg, segIdx) => (
              <span
                key={`${note.id}-${segIdx}`}
                className={`pro-note-bar ${isLayerMuted ? 'is-muted-layer' : ''}`}
                style={{
                  left: `${(seg.start / TOTAL_LOOP_BEATS) * 100}%`,
                  width: `${Math.max(1.8, (seg.length / TOTAL_LOOP_BEATS) * 100)}%`,
                  top: `${topPct}%`,
                  background: color,
                }}
              />
            ));
          })}
        </div>
      );
    }

    // Silly Parrot voice clip blocks
    const clips = project.parrotClips;
    if (clips.length === 0) {
      return (
        <div className="pro-lane__empty">{PRO_EMPTY_HINTS.sillyParrot}</div>
      );
    }

    const useTwoRows = clips.length > 1;
    return (
      <div className="pro-parrot-layer" aria-hidden="true">
        {clips.map((clip, clipIdx) => {
          const triggerBeats = getParrotTriggerBeats(clip);
          const color = PARROT_CLIP_COLORS[clipIdx % PARROT_CLIP_COLORS.length];
          const fxEmoji = ParrotVoiceFXMeta[clip.fx]?.emoji ?? '🦜';
          const rawBeats = !clip.isQuickClip
            ? clip.repeatEveryBar
              ? 4
              : TOTAL_LOOP_BEATS
            : clip.durationSec > 0
              ? Math.min(
                  Math.max((clip.durationSec * project.bpm) / 60, 1.3),
                  clip.repeatEveryBar ? 3.8 : TOTAL_LOOP_BEATS
                )
              : 2.0;

          const rowIdx = useTwoRows ? clipIdx % 2 : 0;
          const topStyle = useTwoRows ? (rowIdx === 0 ? '2px' : '21px') : '8px';
          const heightStyle = useTwoRows ? '17px' : '24px';

          return triggerBeats.map((trigBeat, trigIdx) => {
            const boundedBeats = Math.min(
              rawBeats,
              Math.max(1, TOTAL_LOOP_BEATS - trigBeat)
            );
            return (
              <span
                key={`${clip.id}-${trigIdx}`}
                className={`pro-parrot-clip ${clip.isMuted ? 'is-muted-clip' : ''}`}
                style={{
                  left: `${(trigBeat / TOTAL_LOOP_BEATS) * 100}%`,
                  width: `${Math.max(7, (boundedBeats / TOTAL_LOOP_BEATS) * 100)}%`,
                  top: topStyle,
                  height: heightStyle,
                  background: color,
                }}
              >
                <span>{fxEmoji}</span>
                <span>{clip.name}</span>
              </span>
            );
          });
        })}
      </div>
    );
  };

  return (
    <section
      className={`pro-stage ${audioSnapshot.isPlaying ? 'is-playing' : ''} ${
        isRecording && viewMode === 'daw' ? 'is-recording' : ''
      }`}
      aria-label="Pro Studio Console"
    >
      {/* Top Pro Console Bar */}
      <div className="pro-console-bar">
        <div className="pro-console-bar__left">
          <div className="pro-title-pill">
            <span className="pro-title-pill__text">{project.title}</span>
            {audioSnapshot.isPlaying && (
              <span className="pro-live-pill">LIVE</span>
            )}
          </div>

          {/* Section A / B Switcher + Copy A -> B + A->B Chain */}
          <div className="pro-section-controls">
            <div
              className="pro-seg-group"
              role="group"
              aria-label="Song section"
            >
              <button
                type="button"
                className={`pro-seg-btn ${
                  editingSection === 'A' ? 'is-active' : ''
                } ${livePlayingSection === 'A' ? 'is-live-section' : ''}`}
                aria-pressed={editingSection === 'A'}
                onClick={() => switchSectionAction('A')}
                title="Edit Part A (Verse / Main Groove)"
              >
                {livePlayingSection === 'A' && (
                  <span className="pro-live-dot" aria-hidden="true" />
                )}
                <span>Part A</span>
              </button>

              <button
                type="button"
                className={`pro-seg-btn pro-seg-btn--b ${
                  editingSection === 'B' ? 'is-active' : ''
                } ${livePlayingSection === 'B' ? 'is-live-section' : ''}`}
                aria-pressed={editingSection === 'B'}
                onClick={() =>
                  switchSectionAction('B', { copyCurrentIfEmpty: true })
                }
                title={
                  hasB
                    ? 'Edit Part B (Chorus / Second Section)'
                    : 'Create & edit Part B (copies Part A to start)'
                }
              >
                {livePlayingSection === 'B' && (
                  <span className="pro-live-dot" aria-hidden="true" />
                )}
                <span>Part B</span>
              </button>
            </div>

            <button
              type="button"
              className="pro-mini-btn pro-mini-btn--copy"
              onClick={duplicateAToBAction}
              title="Copy Part A into Part B and turn on A→B Chain"
            >
              <span>{hasB ? 'Copy A → B' : '+ Copy A → B'}</span>
            </button>

            <button
              type="button"
              className={`pro-mini-btn pro-mini-btn--chain ${
                isChainAB ? 'is-active' : ''
              }`}
              aria-pressed={isChainAB}
              onClick={toggleSectionChainAction}
              title="Play Part A then Part B back-to-back"
            >
              <span aria-hidden="true">🔁</span>
              <span>A→B Chain</span>
            </button>

            <button
              type="button"
              className={`pro-mini-btn pro-mini-btn--click ${
                project.metronomeEnabled ? 'is-active' : ''
              }`}
              aria-pressed={Boolean(project.metronomeEnabled)}
              aria-label="Metronome click"
              onClick={toggleMetronomeAction}
              title={
                project.metronomeEnabled
                  ? 'Metronome Click: ON'
                  : 'Metronome Click: OFF'
              }
            >
              <span aria-hidden="true">🥁</span>
              <span>Click</span>
              <span className="pro-click-dot" aria-hidden="true" />
            </button>
          </div>

          {lastTriggeredSfx && (
            <div
              className="pro-sfx-pill"
              style={{ background: lastTriggeredSfx.accentColorHex }}
            >
              <span aria-hidden="true">{lastTriggeredSfx.emoji}</span>
              <span>{lastTriggeredSfx.displayName}</span>
            </div>
          )}
        </div>

        <div className="pro-console-bar__right">
          {/* Mini-DAW vs Band Stage View Toggle */}
          <div className="pro-seg-group" role="group" aria-label="Stage view">
            <button
              type="button"
              className={`pro-seg-btn pro-seg-btn--view ${
                viewMode === 'daw' ? 'is-active' : ''
              }`}
              aria-pressed={viewMode === 'daw'}
              onClick={() => setViewMode('daw')}
              title="Show 4-track Mini-DAW mixer and timeline"
            >
              <span aria-hidden="true">🎛️</span>
              <span>Mini-DAW</span>
            </button>

            <button
              type="button"
              className={`pro-seg-btn pro-seg-btn--view ${
                viewMode === 'stage' ? 'is-active' : ''
              }`}
              aria-pressed={viewMode === 'stage'}
              onClick={() => setViewMode('stage')}
              title="Peek at the dancing Band Stage"
            >
              <span aria-hidden="true">🎭</span>
              <span>Band Stage</span>
            </button>
          </div>

          {/* Live Audio Visualizer Canvas */}
          <ProAudioVisualizer
            audioEngine={audioEngine}
            isPlaying={audioSnapshot.isPlaying}
            vibe={project.vibe}
          />
        </div>
      </div>

      {/* Main Content: Mini-DAW 4-Track Arrangement OR Band Stage Peek */}
      {viewMode === 'stage' ? (
        <div className="pro-stage-band-slot">
          <BandStage />
        </div>
      ) : (
        <div className="pro-daw-grid" aria-label="4-track Mini-DAW arrangement">
          {/* 4-Bar Timeline Ruler */}
          <div className="pro-ruler-row">
            <div className="pro-ruler-meta">
              <span>MIXER · PART {editingSection}</span>
              {livePlayingSection && livePlayingSection !== editingSection && (
                <span className="pro-ruler-playing-badge">
                  🔊 Playing {livePlayingSection}
                </span>
              )}
            </div>

            <div className="pro-ruler-bars" aria-label="4-bar timeline ruler">
              {Array.from({ length: LOOP_BARS }, (_, barIdx) => {
                const isCurrentBar = isPlayingLive && activeBarIndex === barIdx;
                return (
                  <div
                    key={barIdx}
                    className={`pro-ruler-bar ${
                      isCurrentBar ? 'is-current-bar' : ''
                    }`}
                  >
                    <span>Bar {barIdx + 1}</span>
                    <span className="pro-ruler-beats" aria-hidden="true">
                      {[0, 1, 2, 3].map((dotIdx) => (
                        <span
                          key={dotIdx}
                          className={`pro-ruler-beat-pip ${
                            isCurrentBar && beatInBar === dotIdx ? 'is-lit' : ''
                          }`}
                        />
                      ))}
                    </span>
                  </div>
                );
              })}

              {isPlayingLive && (
                <div
                  className={`pro-ruler-playhead ${
                    smoothPlayhead ? 'is-smooth' : ''
                  }`}
                  style={{ left: `${playheadPct}%` }}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>

          {/* 4 Stacked Mixer + Timeline Tracks */}
          <div className="pro-tracks-list">
            {ALL_BAND_MEMBERS.map((memberId) => {
              const meta = BandMemberMeta[memberId];
              const trackLabel = PRO_TRACK_LABELS[memberId];
              const isSelected = selectedMember === memberId;
              const isExplicitlyMuted = project.mutedMembers.includes(memberId);
              const isSolo = project.soloMember === memberId;
              const audible = isMemberAudible(project, memberId);
              const volPct = Math.round(getMemberVolume(project, memberId) * 100);
              const isRecordingThis = audioSnapshot.recordingMember === memberId;
              const recentlyPulsed =
                nowMs - (memberPulses[memberId] || 0) < 220;

              return (
                <div
                  key={memberId}
                  className={[
                    'pro-track-row',
                    isSelected ? 'is-selected' : '',
                    !audible ? 'is-silenced' : '',
                    isRecordingThis ? 'is-recording-track' : '',
                    recentlyPulsed ? 'is-pulsing' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ ['--member-accent' as string]: meta.accentColorHex }}
                >
                  {/* Left Mixer Channel Strip */}
                  <div className="pro-strip">
                    <div className="pro-strip__top">
                      <button
                        type="button"
                        className="pro-strip__select"
                        onClick={() => setSelectedMember(memberId)}
                        aria-label={`Select ${meta.displayName}`}
                        aria-pressed={isSelected}
                      >
                        <span className="pro-strip__avatar" aria-hidden="true">
                          <img
                            src={meta.spriteUrl}
                            alt=""
                            className="pro-strip__sprite"
                            draggable={false}
                          />
                        </span>
                        <span className="pro-strip__name">{trackLabel}</span>
                      </button>

                      <div className="pro-strip__btns">
                        <button
                          type="button"
                          className={`pro-ms-btn pro-ms-btn--mute ${
                            isExplicitlyMuted ? 'is-active' : ''
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleMuteMember(memberId);
                          }}
                          aria-label={
                            isExplicitlyMuted
                              ? `Unmute ${meta.displayName}`
                              : `Mute ${meta.displayName}`
                          }
                          aria-pressed={isExplicitlyMuted}
                          title={isExplicitlyMuted ? 'Unmute track' : 'Mute track'}
                        >
                          M
                        </button>

                        <button
                          type="button"
                          className={`pro-ms-btn pro-ms-btn--solo ${
                            isSolo ? 'is-active' : ''
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSoloMember(memberId);
                          }}
                          aria-label={
                            isSolo
                              ? `Unsolo ${meta.displayName}`
                              : `Solo ${meta.displayName}`
                          }
                          aria-pressed={isSolo}
                          title={isSolo ? 'Turn off Solo' : 'Solo track'}
                        >
                          S
                        </button>

                        <button
                          type="button"
                          className="pro-ms-btn pro-ms-btn--edit"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickEdit(memberId);
                          }}
                          aria-label={
                            memberId === 'dinoDrummer'
                              ? 'Edit Dino Drums pattern'
                              : `Edit ${meta.displayName} track`
                          }
                          title={
                            memberId === 'dinoDrummer'
                              ? 'Open Dino Drums pattern below'
                              : `Open ${trackLabel} Track Editor`
                          }
                        >
                          <span aria-hidden="true">✏️</span>
                        </button>
                      </div>
                    </div>

                    <div className="pro-strip__vol">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={volPct}
                        className="pro-vol-slider"
                        style={{ ['--vol-pct' as string]: `${volPct}%` }}
                        aria-label={`${meta.displayName} volume`}
                        onChange={(e) =>
                          setMemberVolumeAction(
                            memberId,
                            Number(e.target.value) / 100
                          )
                        }
                      />
                      <span className="pro-vol-pct">{volPct}%</span>
                    </div>
                  </div>

                  {/* Right 4-Bar Timeline Lane */}
                  <div
                    className="pro-lane"
                    onClick={() => setSelectedMember(memberId)}
                    role="presentation"
                  >
                    <div className="pro-lane__bar-bg" aria-hidden="true">
                      {Array.from({ length: LOOP_BARS }, (_, barIdx) => (
                        <div
                          key={barIdx}
                          className={`pro-lane__bar-col ${
                            isPlayingLive && activeBarIndex === barIdx
                              ? 'is-active-bar'
                              : ''
                          }`}
                        />
                      ))}
                    </div>

                    {renderTimelineContent(memberId)}

                    {isPlayingLive && (
                      <div
                        className={`pro-playhead ${
                          smoothPlayhead ? 'is-smooth' : ''
                        }`}
                        style={{ left: `${playheadPct}%` }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recording Pill Overlay (in Mini-DAW view; BandStage has its own) */}
      {viewMode === 'daw' &&
        isRecording &&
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
      {viewMode === 'daw' &&
        (audioSnapshot.countInBeat !== null || showGoFlash) && (
          <div
            className="stage-countin-overlay"
            role="status"
            aria-live="polite"
          >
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
