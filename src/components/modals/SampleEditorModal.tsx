import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { detectedNoteLabel } from '../../core/models';
import { MusicalPalette, noteNameWithOctave } from '../../core/theme';
import type { CustomSampleMetadata } from '../../core/types';
import {
  ALLOWED_SAMPLE_DURATIONS,
  DEFAULT_WAVEFORM_BARS,
  MIN_EDITOR_TRIM_SEC,
  computeAutoTrimBounds,
  decodeAudioBlobToMono,
  detectPitchSimple,
  extractWaveformBars,
  formatTimeSec,
  sliceAndEncodeWav,
  type DecodedMonoAudio,
} from '../../state/sampleHelpers';
import { useStudio } from '../../state/StudioContext';

const QUICK_EMOJIS = ['🎤', '🐱', '🦖', '🤪', '🐶', '🚀', '🐸', '🥁'] as const;

const TEST_KEYS: ReadonlyArray<{ label: string; midi: number }> = [
  { label: 'C4', midi: 60 },
  { label: 'D4', midi: 62 },
  { label: 'E4', midi: 64 },
  { label: 'G4', midi: 67 },
  { label: 'C5', midi: 72 },
];

interface CachedTrimSlice {
  key: string;
  samples: Float32Array;
  sampleRate: number;
  rootMidiNote: number;
  audioBuffer: AudioBuffer | null;
}

interface ActiveTestVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

function buildNormalizedTrimSlice(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number
): { sliced: Float32Array; rootMidiNote: number } {
  const safeRate = Math.max(8000, sampleRate);
  const startIdx = Math.max(
    0,
    Math.min(samples.length - 1, Math.floor(startSec * safeRate))
  );
  const minFrames = Math.max(64, Math.floor(MIN_EDITOR_TRIM_SEC * safeRate));
  const rawEndIdx = Math.min(samples.length, Math.ceil(endSec * safeRate));
  const endIdx = Math.min(
    samples.length,
    Math.max(startIdx + minFrames, rawEndIdx)
  );
  const length = Math.max(1, endIdx - startIdx);

  const sliced = new Float32Array(length);
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const v = samples[startIdx + i] ?? 0;
    sliced[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }

  if (peak > 0.005 && peak < 0.85) {
    const gain = Math.min(4.0, 0.88 / peak);
    for (let i = 0; i < length; i++) {
      sliced[i] = Math.max(-0.98, Math.min(0.98, sliced[i] * gain));
    }
  }

  const fadeFrames = Math.min(
    Math.floor(safeRate * 0.004),
    Math.floor(length / 4)
  );
  for (let i = 0; i < fadeFrames; i++) {
    const env = i / Math.max(1, fadeFrames);
    sliced[i] *= env;
    sliced[length - 1 - i] *= env;
  }

  const pitch = detectPitchSimple(sliced, safeRate);
  return { sliced, rootMidiNote: pitch.rootMidiNote };
}

export function SampleEditorModal() {
  const {
    modals,
    closeAllModals,
    project,
    audioEngine,
    audioSnapshot,
    micLevel,
    customSampleMaxSeconds,
    setCustomSampleMaxSeconds,
    toggleCustomSampleRecording,
    loadSampleBlobForEditing,
    applyTrimmedCustomSample,
    triggerNoteOn,
    triggerNoteOff,
    setSynthVoice,
    samplerEmoji,
  } = useStudio();

  const [editingSample, setEditingSample] =
    useState<CustomSampleMetadata | null>(null);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [decoded, setDecoded] = useState<DecodedMonoAudio | null>(null);
  const [isRawSource, setIsRawSource] = useState(false);
  const [waveformBars, setWaveformBars] = useState<number[]>([]);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);

  const [draftName, setDraftName] = useState('');
  const [draftEmoji, setDraftEmoji] = useState(samplerEmoji);
  const [draftLoop, setDraftLoop] = useState(false);
  const [activeHandle, setActiveHandle] = useState<'start' | 'end' | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [activeTestKeys, setActiveTestKeys] = useState<Set<number>>(
    () => new Set()
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const loadedFilenameRef = useRef<string | null>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const sliceCacheRef = useRef<CachedTrimSlice | null>(null);
  const activeTestVoicesRef = useRef<Map<number, ActiveTestVoice>>(new Map());

  const stopAllTestKeyVoices = () => {
    const ctx = previewCtxRef.current;
    for (const [midi, voice] of activeTestVoicesRef.current.entries()) {
      try {
        if (ctx && ctx.state !== 'closed') {
          const t = ctx.currentTime;
          voice.gain.gain.cancelScheduledValues(t);
          voice.gain.gain.setValueAtTime(voice.gain.gain.value, t);
          voice.gain.gain.linearRampToValueAtTime(0.0001, t + 0.03);
          voice.source.stop(t + 0.035);
        } else {
          voice.source.stop();
        }
      } catch {
        // Already stopped
      }
      activeTestVoicesRef.current.delete(midi);
    }
    setActiveTestKeys(new Set());
  };

  const stopPreview = () => {
    if (previewRafRef.current !== null) {
      window.cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    setIsPreviewing(false);
    setPreviewProgress(0);
    audioEngine.stopSamplePreview();
    stopAllTestKeyVoices();
  };

  // Load sample waveform whenever modal opens or a fresh recording finishes
  const targetSample = modals.sampleEditorInitial ?? project.customSample;
  const targetKey = targetSample?.filename ?? null;

  useEffect(() => {
    if (!modals.sampleEditorOpen) {
      loadedFilenameRef.current = null;
      sliceCacheRef.current = null;
      stopAllTestKeyVoices();
      return;
    }
    if (!targetSample) {
      setEditingSample(null);
      setSourceBlob(null);
      setDecoded(null);
      setWaveformBars([]);
      setTrimStartSec(0);
      setTrimEndSec(0);
      setDraftName('');
      setDraftEmoji(samplerEmoji);
      setDraftLoop(false);
      setCommitError(null);
      sliceCacheRef.current = null;
      return;
    }
    if (loadedFilenameRef.current === targetSample.filename) return;
    loadedFilenameRef.current = targetSample.filename;

    let cancelled = false;
    setEditingSample(targetSample);
    setDraftName(targetSample.name);
    setDraftEmoji(targetSample.emoji);
    setDraftLoop(targetSample.loopEnabled);
    setFeedback(null);
    setCommitError(null);
    sliceCacheRef.current = null;

    void loadSampleBlobForEditing(targetSample).then(async (resolved) => {
      if (cancelled || !resolved) return;
      setSourceBlob(resolved.blob);
      setIsRawSource(resolved.isRaw);
      const mono = await decodeAudioBlobToMono(resolved.blob);
      if (cancelled || !mono) return;
      setDecoded(mono);
      setWaveformBars(extractWaveformBars(mono.samples, DEFAULT_WAVEFORM_BARS));
      if (
        resolved.isRaw &&
        targetSample.trimStartSec != null &&
        targetSample.trimEndSec != null &&
        targetSample.trimEndSec - targetSample.trimStartSec >= MIN_EDITOR_TRIM_SEC &&
        targetSample.trimEndSec <= mono.durationSec + 0.05
      ) {
        setTrimStartSec(Math.max(0, targetSample.trimStartSec));
        setTrimEndSec(Math.min(mono.durationSec, targetSample.trimEndSec));
      } else {
        setTrimStartSec(0);
        setTrimEndSec(mono.durationSec);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    loadSampleBlobForEditing,
    modals.sampleEditorOpen,
    samplerEmoji,
    targetKey,
    targetSample,
  ]);

  useEffect(() => {
    return () => {
      stopPreview();
      if (previewCtxRef.current && previewCtxRef.current.state !== 'closed') {
        void previewCtxRef.current.close().catch(() => {});
        previewCtxRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!modals.sampleEditorOpen) return null;

  const totalDur = decoded?.durationSec ?? 0;
  const hasAudio = Boolean(decoded && sourceBlob && totalDur > 0);
  const selectedLen = Math.max(0, trimEndSec - trimStartSec);
  const isSampling = audioSnapshot.isSamplingCustomSound;
  const isWaitingForMic =
    isSampling && audioSnapshot.isWaitingForMicPermission;
  const elapsedSec = Math.min(
    customSampleMaxSeconds,
    audioSnapshot.sampleRecordingProgress * customSampleMaxSeconds
  );

  const safeDur = Math.max(totalDur, 0.01);
  const startFrac = Math.min(Math.max(trimStartSec / safeDur, 0), 1);
  const endFrac = Math.min(Math.max(trimEndSec / safeDur, startFrac), 1);

  const ensurePreviewContext = (): AudioContext | null => {
    if (previewCtxRef.current && previewCtxRef.current.state !== 'closed') {
      if (
        previewCtxRef.current.state === 'suspended' ||
        String(previewCtxRef.current.state) === 'interrupted'
      ) {
        void previewCtxRef.current.resume().catch(() => {});
      }
      return previewCtxRef.current;
    }
    const AudioCtx =
      globalThis.AudioContext ||
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      previewCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  };

  const getCurrentTrimmedAudioSlice = (
    ctx: AudioContext
  ): CachedTrimSlice | null => {
    if (!decoded) return null;
    const key = `${editingSample?.filename ?? 'raw'}:${decoded.samples.length}:${trimStartSec.toFixed(3)}:${trimEndSec.toFixed(3)}`;
    if (sliceCacheRef.current && sliceCacheRef.current.key === key) {
      if (!sliceCacheRef.current.audioBuffer) {
        const buf = ctx.createBuffer(
          1,
          sliceCacheRef.current.samples.length,
          sliceCacheRef.current.sampleRate
        );
        buf.copyToChannel(
          new Float32Array(sliceCacheRef.current.samples),
          0
        );
        sliceCacheRef.current.audioBuffer = buf;
      }
      return sliceCacheRef.current;
    }

    const { sliced, rootMidiNote } = buildNormalizedTrimSlice(
      decoded.samples,
      decoded.sampleRate,
      trimStartSec,
      trimEndSec
    );
    const audioBuffer = ctx.createBuffer(1, sliced.length, decoded.sampleRate);
    audioBuffer.copyToChannel(new Float32Array(sliced), 0);

    const entry: CachedTrimSlice = {
      key,
      samples: sliced,
      sampleRate: decoded.sampleRate,
      rootMidiNote,
      audioBuffer,
    };
    sliceCacheRef.current = entry;
    return entry;
  };

  const updateHandleFromClientX = (handle: 'start' | 'end', clientX: number) => {
    const box = canvasRef.current;
    if (!box || !hasAudio) return;
    const rect = box.getBoundingClientRect();
    const pad = 22;
    const innerWidth = Math.max(40, rect.width - pad * 2);
    const norm = Math.min(Math.max((clientX - rect.left - pad) / innerWidth, 0), 1);
    const sec = norm * totalDur;
    const minSlice = Math.min(MIN_EDITOR_TRIM_SEC, totalDur);

    if (handle === 'start') {
      setTrimStartSec(Math.min(Math.max(0, sec), Math.max(0, trimEndSec - minSlice)));
    } else {
      setTrimEndSec(
        Math.max(Math.min(totalDur, sec), Math.min(totalDur, trimStartSec + minSlice))
      );
    }
    setFeedback(null);
    setCommitError(null);
  };

  const nudgeTrim = (handle: 'start' | 'end', delta: number) => {
    if (!hasAudio) return;
    stopPreview();
    const minSlice = Math.min(MIN_EDITOR_TRIM_SEC, totalDur);
    if (handle === 'start') {
      setTrimStartSec((prev) =>
        Math.min(Math.max(0, prev + delta), Math.max(0, trimEndSec - minSlice))
      );
    } else {
      setTrimEndSec((prev) =>
        Math.max(
          Math.min(totalDur, prev + delta),
          Math.min(totalDur, trimStartSec + minSlice)
        )
      );
    }
    setFeedback(null);
    setCommitError(null);
  };

  const handleAutoTrim = () => {
    if (!decoded) return;
    stopPreview();
    const bounds = computeAutoTrimBounds(decoded.samples, decoded.sampleRate);
    setTrimStartSec(bounds.startSec);
    setTrimEndSec(bounds.endSec);
    setFeedback(null);
    setCommitError(null);
  };

  const handleFullClip = () => {
    if (!decoded) return;
    stopPreview();
    setTrimStartSec(0);
    setTrimEndSec(decoded.durationSec);
    setFeedback(null);
    setCommitError(null);
  };

  const handlePreviewSlice = () => {
    if (!sourceBlob || selectedLen <= 0.02) return;
    if (isPreviewing) {
      stopPreview();
      return;
    }
    stopPreview();
    setIsPreviewing(true);
    setPreviewProgress(0);
    void audioEngine.previewSampleRange(sourceBlob, trimStartSec, trimEndSec);

    const started = performance.now();
    const durMs = Math.max(80, selectedLen * 1000);
    const tick = () => {
      const elapsed = performance.now() - started;
      if (elapsed >= durMs) {
        setIsPreviewing(false);
        setPreviewProgress(0);
        previewRafRef.current = null;
        return;
      }
      setPreviewProgress(elapsed / durMs);
      previewRafRef.current = window.requestAnimationFrame(tick);
    };
    previewRafRef.current = window.requestAnimationFrame(tick);
  };

  const handleCommit = async (saveToBank: boolean) => {
    if (!decoded || !sourceBlob || isSaving) return;
    stopPreview();
    setIsSaving(true);
    setFeedback(null);
    setCommitError(null);
    try {
      const sliced = sliceAndEncodeWav(
        decoded.samples,
        decoded.sampleRate,
        trimStartSec,
        trimEndSec
      );
      const updated = await applyTrimmedCustomSample({
        baseSample: editingSample,
        trimmedBlob: sliced.blob,
        rawBlob: isRawSource ? sourceBlob : null,
        durationSec: sliced.durationSec,
        trimStartSec,
        trimEndSec,
        detectedPitchHz: sliced.detectedPitchHz,
        rootMidiNote: sliced.rootMidiNote,
        name: draftName || 'My Sound',
        emoji: draftEmoji || '🎤',
        loopEnabled: draftLoop,
        saveToBank,
      });
      setEditingSample(updated);
      loadedFilenameRef.current = updated.filename;
      setFeedback(
        saveToBank
          ? `✅ Saved "${updated.name}" to My Sounds!`
          : `✅ Applied "${updated.name}" to Synth!`
      );
      // Audition on Middle C4
      triggerNoteOn('synthUnicorn', 60, 108, 'customSampler');
      window.setTimeout(() => triggerNoteOff('synthUnicorn', 60), 380);
    } catch (err) {
      setCommitError(
        err instanceof Error && err.message
          ? `Could not save your sound: ${err.message}`
          : 'Could not save your sound right now — browser storage may be blocked or full.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const startPitchedTestKey = (midi: number) => {
    setActiveTestKeys((prev) => new Set(prev).add(midi));

    // Audition the EXACT currently-trimmed slice [trimStartSec, trimEndSec] pitched to `midi`
    if (decoded && selectedLen > 0.02) {
      const ctx = ensurePreviewContext();
      if (ctx) {
        const entry = getCurrentTrimmedAudioSlice(ctx);
        if (entry?.audioBuffer) {
          // Release any existing voice on this same key
          const prevVoice = activeTestVoicesRef.current.get(midi);
          if (prevVoice) {
            try {
              prevVoice.source.stop();
            } catch {
              // Ignore
            }
            activeTestVoicesRef.current.delete(midi);
          }

          const source = ctx.createBufferSource();
          source.buffer = entry.audioBuffer;
          source.playbackRate.value = Math.pow(
            2,
            (midi - entry.rootMidiNote) / 12
          );
          source.loop = draftLoop;

          const gain = ctx.createGain();
          const t = ctx.currentTime;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.88, t + 0.008);

          source.connect(gain);
          gain.connect(ctx.destination);
          source.start(t);

          const voice: ActiveTestVoice = { source, gain };
          activeTestVoicesRef.current.set(midi, voice);
          source.onended = () => {
            if (activeTestVoicesRef.current.get(midi) === voice) {
              activeTestVoicesRef.current.delete(midi);
            }
          };
          return;
        }
      }
    }

    // Fallback when Web Audio AudioContext is unavailable or no local trim buffer is loaded
    if (project.synthVoice !== 'customSampler') {
      setSynthVoice('customSampler');
    }
    triggerNoteOn('synthUnicorn', midi, 108, 'customSampler');
  };

  const stopPitchedTestKey = (midi: number) => {
    const voice = activeTestVoicesRef.current.get(midi);
    if (voice) {
      activeTestVoicesRef.current.delete(midi);
      const ctx = previewCtxRef.current;
      try {
        if (ctx && ctx.state !== 'closed') {
          const t = ctx.currentTime;
          voice.gain.gain.cancelScheduledValues(t);
          voice.gain.gain.setValueAtTime(voice.gain.gain.value, t);
          voice.gain.gain.linearRampToValueAtTime(0.0001, t + 0.045);
          voice.source.stop(t + 0.05);
        } else {
          voice.source.stop();
        }
      } catch {
        // Ignore already ended
      }
    } else {
      triggerNoteOff('synthUnicorn', midi);
    }

    setActiveTestKeys((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  };

  const handleTestKeyDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    midi: number
  ) => {
    e.preventDefault();
    startPitchedTestKey(midi);
  };

  const handleTestKeyKeyboardDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    midi: number
  ) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!e.repeat) {
      startPitchedTestKey(midi);
    }
  };

  const handleTestKeyKeyboardUp = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    midi: number
  ) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    stopPitchedTestKey(midi);
  };

  const tunedLabel = editingSample
    ? detectedNoteLabel(editingSample)
      ? `🎵 Tuned to ${detectedNoteLabel(editingSample)}`
      : `🎵 Tuned to ${noteNameWithOctave(editingSample.rootMidiNote)}`
    : null;

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Trim and Name Your Sound"
      onClick={() => {
        stopPreview();
        closeAllModals();
      }}
    >
      <div
        className="studio-modal studio-modal--wide"
        style={{ maxWidth: 880 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">✂️</span> Trim &amp; Name Your Sound
          </h2>
          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: '#1E2338',
              ['--btn-fg' as string]: '#FFFFFF',
            }}
            onClick={() => {
              stopPreview();
              closeAllModals();
            }}
          >
            Done
          </button>
        </div>

        <div className="studio-modal__body">
          {/* 1. Hero Recorder Card */}
          <div className="modal-section-card" style={{ background: '#FFF1F2' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                className="chunky-btn chunky-btn--lg"
                style={{
                  ['--btn-fill' as string]: isSampling ? '#EA580C' : '#FF3B5C',
                  ['--btn-fg' as string]: '#FFFFFF',
                }}
                onClick={() => {
                  stopPreview();
                  void toggleCustomSampleRecording();
                }}
              >
                <span aria-hidden="true">{isSampling ? '■' : '🔴'}</span>
                <span>
                  {isWaitingForMic
                    ? 'Allow Mic...'
                    : isSampling
                      ? `Stop (${elapsedSec.toFixed(1)}s / ${customSampleMaxSeconds}s)`
                      : 'Record New Sound'}
                </span>
              </button>

              <div
                style={{
                  flex: '1 1 180px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  className="sampler-live-meter"
                  style={{ width: '100%', height: 18 }}
                >
                  <div
                    className="sampler-live-meter__fill"
                    style={{
                      width: `${Math.round(
                        Math.min(
                          1,
                          isSampling && !isWaitingForMic
                            ? Math.max(0.08, micLevel)
                            : 0
                        ) * 100
                      )}%`,
                    }}
                  />
                </div>
                <div
                  style={{
                    height: 8,
                    borderRadius: 999,
                    background: '#FFFFFF',
                    border: '1.5px solid rgba(30,35,56,0.35)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.round(
                        (isSampling && !isWaitingForMic
                          ? audioSnapshot.sampleRecordingProgress
                          : 0) * 100
                      )}%`,
                      background:
                        'linear-gradient(90deg, #FF5E7E 0%, #F59E0B 100%)',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 900,
                    color: '#535A7A',
                  }}
                >
                  Max:
                </span>
                {ALLOWED_SAMPLE_DURATIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isSampling}
                    className={`chunky-btn chunky-btn--xs ${
                      customSampleMaxSeconds === sec ? 'is-pressed' : ''
                    }`}
                    style={{
                      ['--btn-fill' as string]:
                        customSampleMaxSeconds === sec ? '#FDE047' : '#FFFFFF',
                    }}
                    onClick={() => setCustomSampleMaxSeconds(sec)}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {isWaitingForMic && (
              <div className="sampler-badge">
                🎤 Ask a grown-up to tap Allow!
              </div>
            )}

            {audioSnapshot.customSampleIssue && (
              <div className="sampler-badge sampler-badge--error">
                💬 {audioSnapshot.customSampleIssue}
              </div>
            )}
          </div>

          {/* 2. 72-Bar Interactive Waveform Trim Editor */}
          <div className="modal-section-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
                ✂️ Trim Waveform
              </strong>

              {hasAudio && (
                <span className="deck-status-pill deck-status-pill--warm">
                  Start {formatTimeSec(trimStartSec)} · End{' '}
                  {formatTimeSec(trimEndSec)} · Length {formatTimeSec(selectedLen)}
                </span>
              )}

              {tunedLabel && (
                <span className="deck-status-pill deck-status-pill--good">
                  {tunedLabel}
                </span>
              )}
            </div>

            {hasAudio ? (
              <>
                <div ref={canvasRef} className="waveform-canvas-box">
                  {/* Selection Highlight */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `calc(22px + (100% - 44px) * ${startFrac})`,
                      width: `calc((100% - 44px) * ${Math.max(0.01, endFrac - startFrac)})`,
                      background: 'rgba(253, 224, 71, 0.12)',
                      borderTop: '3.5px solid #FACC15',
                      borderBottom: '3.5px solid #FACC15',
                      pointerEvents: 'none',
                    }}
                  />

                  {/* 72 Waveform Bars */}
                  <div className="waveform-bars-row">
                    {waveformBars.map((amp, idx) => {
                      const barFrac = (idx + 0.5) / waveformBars.length;
                      const inside = barFrac >= startFrac && barFrac <= endFrac;
                      return (
                        <span
                          key={idx}
                          className="waveform-bar"
                          style={{
                            height: `${Math.round(Math.max(10, amp * 92))}%`,
                            background: inside
                              ? 'linear-gradient(180deg, #FDE047 0%, #FF5E7E 100%)'
                              : 'rgba(148, 163, 184, 0.35)',
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Dimmed outer curtains */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: `calc(22px + (100% - 44px) * ${startFrac})`,
                      background: 'rgba(0, 0, 0, 0.42)',
                      pointerEvents: 'none',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      right: 0,
                      width: `calc(22px + (100% - 44px) * ${1 - endFrac})`,
                      background: 'rgba(0, 0, 0, 0.42)',
                      pointerEvents: 'none',
                    }}
                  />

                  {/* Preview Playhead */}
                  {isPreviewing && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 4,
                        bottom: 4,
                        width: 3,
                        background: '#38BDF8',
                        boxShadow: '0 0 8px #38BDF8',
                        left: `calc(22px + (100% - 44px) * ${
                          startFrac + (endFrac - startFrac) * previewProgress
                        })`,
                        pointerEvents: 'none',
                        zIndex: 4,
                      }}
                    />
                  )}

                  {/* Draggable Start Handle */}
                  <div
                    role="slider"
                    aria-label="Trim start handle"
                    aria-valuemin={0}
                    aria-valuemax={Number(totalDur.toFixed(2))}
                    aria-valuenow={Number(trimStartSec.toFixed(2))}
                    tabIndex={0}
                    className={`waveform-handle ${
                      activeHandle === 'start' ? 'is-active' : ''
                    }`}
                    style={{
                      left: `calc((100% - 44px) * ${startFrac})`,
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      stopPreview();
                      setActiveHandle('start');
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // Ignore
                      }
                      updateHandleFromClientX('start', e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (activeHandle !== 'start') return;
                      updateHandleFromClientX('start', e.clientX);
                    }}
                    onPointerUp={() => setActiveHandle(null)}
                    onPointerCancel={() => setActiveHandle(null)}
                  >
                    ◀
                  </div>

                  {/* Draggable End Handle */}
                  <div
                    role="slider"
                    aria-label="Trim end handle"
                    aria-valuemin={0}
                    aria-valuemax={Number(totalDur.toFixed(2))}
                    aria-valuenow={Number(trimEndSec.toFixed(2))}
                    tabIndex={0}
                    className={`waveform-handle ${
                      activeHandle === 'end' ? 'is-active' : ''
                    }`}
                    style={{
                      left: `calc(22px + (100% - 44px) * ${endFrac})`,
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      stopPreview();
                      setActiveHandle('end');
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // Ignore
                      }
                      updateHandleFromClientX('end', e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (activeHandle !== 'end') return;
                      updateHandleFromClientX('end', e.clientX);
                    }}
                    onPointerUp={() => setActiveHandle(null)}
                    onPointerCancel={() => setActiveHandle(null)}
                  >
                    ▶
                  </div>
                </div>

                {/* Fine Touch Stepper Controls for Start & End */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#535A7A' }}>
                      Start:
                    </span>
                    <button
                      type="button"
                      className="chunky-btn chunky-btn--xs"
                      onClick={() => nudgeTrim('start', -0.05)}
                    >
                      −0.05s
                    </button>
                    <button
                      type="button"
                      className="chunky-btn chunky-btn--xs"
                      onClick={() => nudgeTrim('start', 0.05)}
                    >
                      +0.05s
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#535A7A' }}>
                      End:
                    </span>
                    <button
                      type="button"
                      className="chunky-btn chunky-btn--xs"
                      onClick={() => nudgeTrim('end', -0.05)}
                    >
                      −0.05s
                    </button>
                    <button
                      type="button"
                      className="chunky-btn chunky-btn--xs"
                      onClick={() => nudgeTrim('end', 0.05)}
                    >
                      +0.05s
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div
                className="waveform-canvas-box"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  color: '#FFFFFF',
                  textAlign: 'center',
                  padding: 16,
                }}
              >
                <span style={{ fontSize: '1.8rem' }}>🌊</span>
                <strong style={{ fontFamily: 'var(--font-display)' }}>
                  Record a funny sound above to see &amp; trim its waveform!
                </strong>
              </div>
            )}

            {/* Preview / Auto-Trim / Full Clip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <button
                type="button"
                className="chunky-btn chunky-btn--sm"
                style={{
                  ['--btn-fill' as string]: isPreviewing ? '#FDA4AF' : '#BAE6FD',
                }}
                disabled={!hasAudio || isSampling}
                onClick={handlePreviewSlice}
              >
                {isPreviewing ? (
                  <Square size={12} fill="currentColor" strokeWidth={2.5} />
                ) : (
                  <Play size={12} fill="currentColor" strokeWidth={2.5} />
                )}
                <span>{isPreviewing ? 'Stop' : 'Preview'}</span>
              </button>

              <button
                type="button"
                className="chunky-btn chunky-btn--sm"
                style={{ ['--btn-fill' as string]: '#FEF08A' }}
                disabled={!hasAudio || isSampling}
                onClick={handleAutoTrim}
              >
                <span>✨ Auto-Trim</span>
              </button>

              <button
                type="button"
                className="chunky-btn chunky-btn--sm"
                style={{ ['--btn-fill' as string]: '#E9D5FF' }}
                disabled={!hasAudio || isSampling}
                onClick={handleFullClip}
              >
                <span>↩ Full Clip</span>
              </button>
            </div>
          </div>

          {/* 3. Name, Emoji, Loop & Apply / Save */}
          <div className="modal-section-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setFeedback(null);
                  setCommitError(null);
                }}
                placeholder="Cat Meow, Dino Roar..."
                aria-label="Sample name"
                className="modal-text-input"
                style={{ flex: '1 1 200px' }}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                {QUICK_EMOJIS.map((emoji) => {
                  const chosen = draftEmoji === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      className={`chunky-btn chunky-btn--sm ${
                        chosen ? 'is-pressed' : ''
                      }`}
                      style={{
                        width: 38,
                        padding: 0,
                        fontSize: '1.15rem',
                        ['--btn-fill' as string]: chosen ? '#FDE047' : '#FFFFFF',
                      }}
                      onClick={() => {
                        setDraftEmoji(emoji);
                        setFeedback(null);
                      }}
                      aria-label={`Choose icon ${emoji}`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className={`chunky-btn chunky-btn--sm ${
                  draftLoop ? 'is-pressed' : ''
                }`}
                style={{
                  ['--btn-fill' as string]: draftLoop ? '#2DD4BF' : '#FFFFFF',
                }}
                onClick={() => {
                  setDraftLoop((l) => !l);
                  setFeedback(null);
                }}
              >
                🔁 Loop
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 10,
              }}
            >
              <button
                type="button"
                className="chunky-btn chunky-btn--lg"
                style={{ ['--btn-fill' as string]: '#BAE6FD' }}
                disabled={!hasAudio || isSampling || isSaving}
                onClick={() => void handleCommit(false)}
              >
                ✂️ Apply to Synth
              </button>

              <button
                type="button"
                className="chunky-btn chunky-btn--lg"
                style={{ ['--btn-fill' as string]: '#86EFAC' }}
                disabled={!hasAudio || isSampling || isSaving}
                onClick={() => void handleCommit(true)}
              >
                💾 Save to My Sounds
              </button>
            </div>

            {feedback && (
              <div className="deck-status-pill deck-status-pill--good">
                {feedback}
              </div>
            )}

            {commitError && (
              <div className="sampler-badge sampler-badge--error">
                ⚠️ {commitError}
              </div>
            )}
          </div>

          {/* 4. 5-Key Pitch Test Strip (C4 D4 E4 G4 C5) — previews the live trimmed slice */}
          <div className="modal-section-card" style={{ background: '#F4F1FF' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <strong style={{ fontFamily: 'var(--font-display)' }}>
                🎹 Pitch Test Strip
              </strong>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#535A7A' }}>
                Hear your trimmed sound pitched high &amp; low!
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {TEST_KEYS.map((key) => {
                const pressed = activeTestKeys.has(key.midi);
                return (
                  <button
                    key={key.midi}
                    type="button"
                    className={`chunky-btn chunky-btn--lg ${
                      pressed ? 'is-pressed' : ''
                    }`}
                    style={{
                      ['--btn-fill' as string]: MusicalPalette.color(key.midi),
                      ['--btn-fg' as string]: '#FFFFFF',
                      textShadow: '0 1px 0 rgba(30,35,56,0.55)',
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => handleTestKeyDown(e, key.midi)}
                    onPointerUp={() => stopPitchedTestKey(key.midi)}
                    onPointerCancel={() => stopPitchedTestKey(key.midi)}
                    onPointerLeave={() => stopPitchedTestKey(key.midi)}
                    onKeyDown={(e) => handleTestKeyKeyboardDown(e, key.midi)}
                    onKeyUp={(e) => handleTestKeyKeyboardUp(e, key.midi)}
                    onBlur={() => stopPitchedTestKey(key.midi)}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    {key.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
