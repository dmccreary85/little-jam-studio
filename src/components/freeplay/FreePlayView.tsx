import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  AudioEngineSnapshot,
  IStudioAudioEngine,
  MicPitchEvent,
  MicPitchStatus,
} from '../../core/audioContract';
import {
  arpeggioPattern,
  baseMidiNote,
  clampedOctaveShift,
  diatonicChordName,
  diatonicTriad,
  mappedVisibleNote,
  normalizedKeyCenterX,
  noteNameWithOctave,
  OCTAVE_SHIFT_MAX,
  OCTAVE_SHIFT_MIN,
  octaveBadgeLabel,
  rangeLabel,
  sparkleColorHex,
  transposedNote,
} from '../../core/freePlayTheory';
import {
  addRecordedLayer,
  createNoteEvent,
  detectedNoteLabel,
  FreePlayGrooveModeMeta,
  FreePlayInstrumentMeta,
  FreePlayKeySpanMeta,
  FreePlayModeMeta,
  generateId,
  TOTAL_LOOP_BEATS,
  wrappedBeat,
} from '../../core/models';
import { listCustomSamplePresets, saveCustomSamplePreset } from '../../core/storage';
import { getStudioPalette } from '../../core/theme';
import type {
  BandMember,
  BandVibe,
  FloatingNoteSparkle,
  FreePlayGrooveMode,
  FreePlayInputSource,
  FreePlayInstrument,
  FreePlayKeySpan,
  FreePlayLayer,
  FreePlayMode,
  NoteEvent,
  SavedSampleRecord,
  SongProject,
  SynthVoice,
} from '../../core/types';
import { FreePlayKeyboard } from './FreePlayKeyboard';
import {
  FREEPLAY_LAYER_COLORS,
  FREEPLAY_MAX_LAYERS,
  FreePlayLooper,
} from './FreePlayLooper';
import './freeplay.css';

export interface FreePlayViewProps {
  vibe: BandVibe;
  project: SongProject;
  onProjectChange: (next: SongProject) => void;
  audioEngine: IStudioAudioEngine;
  onSendToStudio?: (
    notes: NoteEvent[],
    member: BandMember,
    voice: SynthVoice,
    label: string
  ) => void;
  onSendLayersToStudio?: (layers: FreePlayLayer[]) => void;
  persistedLayers?: FreePlayLayer[];
  onPersistedLayersChange?: (layers: FreePlayLayer[]) => void;
  onOpenSampleEditor?: () => void;
  onOpenSavedSamples?: () => void;
}

const ALL_FREEPLAY_INSTRUMENTS: readonly FreePlayInstrument[] = [
  'sparkleKeytar',
  'funkyPiano',
  'spaceSynth',
  'kalimbaBell',
  'bassBear',
  'mySound',
];

const ALL_PLAY_MODES: readonly FreePlayMode[] = [
  'single',
  'autoChord',
  'rainbowArp',
];

const ALL_GROOVE_MODES: readonly FreePlayGrooveMode[] = [
  'off',
  'softClick',
  'miniBeat',
];

const SPARKLE_SYMBOLS = ['♪', '♫', '★', '✨'] as const;
const SUSTAIN_HOLD_MS = 1150;
const ECHO_DELAYS_MS = [280, 560] as const;
const ECHO_VELOCITY_FACTORS = [0.58, 0.34] as const;
const ECHO_NOTE_DURATION_MS = 230;
const SPARKLE_LIFETIME_MS = 950;

interface HeldKeyBinding {
  member: BandMember;
  audioNotes: number[];
  visualNotes: number[];
}

interface PendingSustainOff {
  dueAt: number;
  member: BandMember;
  audioNote: number;
  visualNote: number;
}

interface PendingEcho {
  dueAt: number;
  member: BandMember;
  voice: SynthVoice;
  audioNote: number;
  visualNote: number;
  velocity: number;
}

interface PendingEchoOff {
  dueAt: number;
  member: BandMember;
  audioNote: number;
}

interface ActiveLoopPlaybackNote {
  layerId: string;
  member: BandMember;
  audioNote: number;
  remainingBeats: number;
}

interface OpenRecordedNote {
  id: string;
  audioNote: number;
  velocity: number;
  startBeat: number;
  startElapsedBeats: number;
  voice: SynthVoice;
}

function initialInstrumentForProject(voice: SynthVoice): FreePlayInstrument {
  switch (voice) {
    case 'sparkleKeytar':
      return 'sparkleKeytar';
    case 'funkyPiano':
      return 'funkyPiano';
    case 'spaceSynth':
      return 'spaceSynth';
    case 'kalimbaBell':
      return 'kalimbaBell';
    case 'customSampler':
      return 'mySound';
  }
}

function defaultKeySpanForViewport(): FreePlayKeySpan {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'oneOctave';
  }
  return 'twoOctaves';
}

function defaultModesDrawerOpen(): boolean {
  if (typeof window !== 'undefined' && window.innerWidth < 820) {
    return false;
  }
  return true;
}

function computeNextLayerNumber(items: readonly FreePlayLayer[]): number {
  if (items.length === 0) return 1;
  let maxNum = items.length;
  for (const layer of items) {
    const match = /(\d+)\s*$/.exec(layer.name);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return maxNum + 1;
}

function areLayersEquivalent(
  a: readonly FreePlayLayer[],
  b: readonly FreePlayLayer[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const la = a[i];
    const lb = b[i];
    if (
      la.id !== lb.id ||
      la.isMuted !== lb.isMuted ||
      la.name !== lb.name ||
      la.voice !== lb.voice ||
      la.member !== lb.member ||
      la.notes.length !== lb.notes.length
    ) {
      return false;
    }
  }
  return true;
}

function voiceKey(member: BandMember, midiNote: number): string {
  return `${member}:${midiNote}`;
}

export function FreePlayView({
  vibe,
  project,
  onProjectChange,
  audioEngine,
  onSendToStudio,
  onSendLayersToStudio,
  persistedLayers,
  onPersistedLayersChange,
  onOpenSampleEditor,
  onOpenSavedSamples,
}: FreePlayViewProps) {
  const palette = getStudioPalette(vibe);

  // Instrument & creative controls
  const [selectedInstrument, setSelectedInstrument] =
    useState<FreePlayInstrument>(() =>
      initialInstrumentForProject(project.synthVoice)
    );
  const [modesDrawerOpen, setModesDrawerOpen] = useState<boolean>(
    defaultModesDrawerOpen
  );
  const [playMode, setPlayMode] = useState<FreePlayMode>('single');
  const [keySpan, setKeySpan] = useState<FreePlayKeySpan>(
    defaultKeySpanForViewport
  );
  const [octaveShift, setOctaveShift] = useState<number>(0);
  const [sustainEnabled, setSustainEnabled] = useState<boolean>(false);
  const [echoEnabled, setEchoEnabled] = useState<boolean>(false);
  const [grooveMode, setGrooveMode] = useState<FreePlayGrooveMode>('off');
  const [groovePulseHit, setGroovePulseHit] = useState<boolean>(false);
  const [savedSampleCount, setSavedSampleCount] = useState<number>(0);
  const savedSampleCountRef = useRef<number>(0);
  const [highlightSampleRecordBtn, setHighlightSampleRecordBtn] =
    useState<boolean>(false);

  // Mic listener state
  const [micStatus, setMicStatus] = useState<MicPitchStatus>('off');
  const [micMessage, setMicMessage] = useState<string | null>(null);
  const [micActiveNote, setMicActiveNote] = useState<number | null>(null);

  // My Sound recording telemetry from audio engine
  const [engineSnap, setEngineSnap] = useState<AudioEngineSnapshot>(() =>
    audioEngine.getState()
  );

  // Keyboard visual state
  const [activeNotes, setActiveNotes] = useState<Set<number>>(() => new Set());
  const [loopPlaybackNotes, setLoopPlaybackNotes] = useState<Set<number>>(
    () => new Set()
  );
  const [sparkles, setSparkles] = useState<FloatingNoteSparkle[]>([]);
  const [liveBadgeText, setLiveBadgeText] = useState<string>(
    '✨ Tap any rainbow key to play!'
  );
  const [liveChordName, setLiveChordName] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Looper UI state (synced with persistedLayers when provided)
  const [layers, setLayers] = useState<FreePlayLayer[]>(() =>
    persistedLayers ? [...persistedLayers] : []
  );
  const [undoDepth, setUndoDepth] = useState<number>(0);
  const [liveRecordingNotes, setLiveRecordingNotes] = useState<NoteEvent[]>([]);
  const [isLoopPlaying, setIsLoopPlaying] = useState<boolean>(false);
  const [isLoopRecording, setIsLoopRecording] = useState<boolean>(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [activeLayerIds, setActiveLayerIds] = useState<Set<string>>(
    () => new Set()
  );

  const baseMidi = baseMidiNote(octaveShift);

  // Latest values in refs for deterministic 60fps loop & callbacks
  const vibeRef = useRef(vibe);
  vibeRef.current = vibe;
  const projectRef = useRef(project);
  projectRef.current = project;
  const instrumentRef = useRef(selectedInstrument);
  instrumentRef.current = selectedInstrument;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const keySpanRef = useRef(keySpan);
  keySpanRef.current = keySpan;
  const baseMidiRef = useRef(baseMidi);
  baseMidiRef.current = baseMidi;
  const sustainRef = useRef(sustainEnabled);
  sustainRef.current = sustainEnabled;
  const echoRef = useRef(echoEnabled);
  echoRef.current = echoEnabled;
  const grooveModeRef = useRef(grooveMode);
  grooveModeRef.current = grooveMode;

  // Engine internal mutable state (no stale closures, zero unnecessary renders)
  const voiceRefCountsRef = useRef<Map<string, number>>(new Map());
  const heldBindingsRef = useRef<Map<string, HeldKeyBinding>>(new Map());
  const pendingSustainRef = useRef<PendingSustainOff[]>([]);
  const pendingEchoesRef = useRef<PendingEcho[]>([]);
  const pendingEchoOffsRef = useRef<PendingEchoOff[]>([]);
  const visualHoldCountsRef = useRef<Map<number, number>>(new Map());

  // Rainbow Arp state
  const heldArpRootsRef = useRef<number[]>([]);
  const arpStepIndexRef = useRef<number>(0);
  const arpNextStepAtRef = useRef<number>(0);
  const activeArpVoiceRef = useRef<{
    member: BandMember;
    audioNote: number;
    visualNote: number;
    releaseAt: number;
  } | null>(null);

  // Looper mutable clock state
  const layersRef = useRef<FreePlayLayer[]>(layers);
  const undoStackRef = useRef<FreePlayLayer[][]>([]);
  const onPersistedLayersChangeRef = useRef(onPersistedLayersChange);
  onPersistedLayersChangeRef.current = onPersistedLayersChange;
  const prevPersistedLayersPropRef = useRef<FreePlayLayer[] | undefined>(
    persistedLayers
  );
  const isPlayingRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);
  const countInBeatRef = useRef<number | null>(null);
  const countInProgressRef = useRef<number>(0);
  const currentBeatRef = useRef<number>(0);
  const recordingInstrumentRef = useRef<FreePlayInstrument | null>(null);
  const recordingElapsedBeatsRef = useRef<number>(0);
  const openRecordedNotesRef = useRef<OpenRecordedNote[]>([]);
  const finishedRecordedNotesRef = useRef<NoteEvent[]>([]);
  const activePlaybackNotesRef = useRef<ActiveLoopPlaybackNote[]>([]);
  const lastGrooveStepRef = useRef<number>(-1);
  const nextLayerNumberRef = useRef<number>(computeNextLayerNumber(layers));
  const isSamplingLocallyRef = useRef<boolean>(false);

  // Mic suppression & sparkle pruning
  const micSuppressUntilRef = useRef<number>(0);
  const micHoldTimerRef = useRef<number | null>(null);
  const micActiveMidiRef = useRef<number | null>(null);
  const sparkleCounterRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const groovePulseTimerRef = useRef<number | null>(null);
  const sampleHighlightTimerRef = useRef<number | null>(null);

  // RAF loop handle
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  const triggerHighlightSampleRecord = useCallback(() => {
    setHighlightSampleRecordBtn(true);
    if (sampleHighlightTimerRef.current !== null) {
      window.clearTimeout(sampleHighlightTimerRef.current);
    }
    sampleHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightSampleRecordBtn(false);
      sampleHighlightTimerRef.current = null;
    }, 2400);
  }, []);

  const updateLayers = useCallback(
    (
      next: FreePlayLayer[],
      options?: { pushUndoSnapshot?: FreePlayLayer[] }
    ) => {
      if (options?.pushUndoSnapshot !== undefined) {
        const snapshot = [...options.pushUndoSnapshot];
        undoStackRef.current = [...undoStackRef.current.slice(-19), snapshot];
        setUndoDepth(undoStackRef.current.length);
      }
      layersRef.current = next;
      setLayers(next);
      if (next.length === 0) {
        nextLayerNumberRef.current = 1;
      } else {
        nextLayerNumberRef.current = Math.max(
          nextLayerNumberRef.current,
          computeNextLayerNumber(next)
        );
      }
      onPersistedLayersChangeRef.current?.(next);
    },
    []
  );

  // Sync external persistedLayers prop updates cleanly without loops
  useEffect(() => {
    if (persistedLayers !== prevPersistedLayersPropRef.current) {
      prevPersistedLayersPropRef.current = persistedLayers;
      if (
        persistedLayers &&
        !areLayersEquivalent(persistedLayers, layersRef.current)
      ) {
        const copy = [...persistedLayers];
        layersRef.current = copy;
        setLayers(copy);
        nextLayerNumberRef.current = computeNextLayerNumber(copy);
      }
    }
  }, [persistedLayers]);

  // Load saved custom sample preset count when My Sound is open so empty bank stays uncluttered
  const refreshSavedSampleCount = useCallback(async (isCancelled?: () => boolean) => {
    try {
      const presets = await listCustomSamplePresets();
      if (isCancelled?.()) return;
      if (presets.length !== savedSampleCountRef.current) {
        savedSampleCountRef.current = presets.length;
        setSavedSampleCount(presets.length);
      }
    } catch {
      // Ignore storage inspection failures gracefully
    }
  }, []);

  useEffect(() => {
    if (selectedInstrument !== 'mySound') return;
    let cancelled = false;
    void refreshSavedSampleCount(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [project.customSample?.id, refreshSavedSampleCount, selectedInstrument]);

  // Clear Record My Sound highlight once a sample exists
  useEffect(() => {
    if (project.customSample) {
      setHighlightSampleRecordBtn(false);
    }
  }, [project.customSample]);

  // Subscribe to audio engine snapshot for My Sound capture progress
  useEffect(() => {
    const unsub = audioEngine.subscribe((snap) => {
      setEngineSnap(snap);
    });
    return unsub;
  }, [audioEngine]);

  // Helper: sync visual active keys Set
  const syncActiveVisualNotes = useCallback(() => {
    const next = new Set<number>();
    const base = baseMidiRef.current;
    const span = keySpanRef.current;
    visualHoldCountsRef.current.forEach((count, midi) => {
      if (count > 0) {
        next.add(mappedVisibleNote(midi, base, span));
      }
    });
    if (activeArpVoiceRef.current) {
      next.add(
        mappedVisibleNote(activeArpVoiceRef.current.visualNote, base, span)
      );
    }
    if (micActiveMidiRef.current !== null) {
      next.add(mappedVisibleNote(micActiveMidiRef.current, base, span));
    }
    setActiveNotes(next);
  }, []);

  const addVisualHold = useCallback(
    (visualNote: number) => {
      const prev = visualHoldCountsRef.current.get(visualNote) ?? 0;
      visualHoldCountsRef.current.set(visualNote, prev + 1);
      syncActiveVisualNotes();
    },
    [syncActiveVisualNotes]
  );

  const removeVisualHold = useCallback(
    (visualNote: number) => {
      const prev = (visualHoldCountsRef.current.get(visualNote) ?? 1) - 1;
      if (prev <= 0) {
        visualHoldCountsRef.current.delete(visualNote);
      } else {
        visualHoldCountsRef.current.set(visualNote, prev);
      }
      syncActiveVisualNotes();
    },
    [syncActiveVisualNotes]
  );

  // Audio voice ref-counting helpers
  const triggerVoiceOn = useCallback(
    (
      member: BandMember,
      audioNote: number,
      velocity: number,
      voice: SynthVoice
    ) => {
      void audioEngine.unlock();
      const key = voiceKey(member, audioNote);
      const count = (voiceRefCountsRef.current.get(key) ?? 0) + 1;
      voiceRefCountsRef.current.set(key, count);
      audioEngine.noteOn(member, audioNote, velocity, voice);
    },
    [audioEngine]
  );

  const releaseVoiceOff = useCallback(
    (member: BandMember, audioNote: number) => {
      const key = voiceKey(member, audioNote);
      const prev = voiceRefCountsRef.current.get(key) ?? 0;
      if (prev <= 1) {
        voiceRefCountsRef.current.delete(key);
        audioEngine.noteOff(member, audioNote);
      } else {
        voiceRefCountsRef.current.set(key, prev - 1);
      }
    },
    [audioEngine]
  );

  // Sparkle launcher
  const spawnSparkle = useCallback((visualMidi: number, isEcho: boolean) => {
    const idx = sparkleCounterRef.current++;
    const symbol = SPARKLE_SYMBOLS[idx % SPARKLE_SYMBOLS.length];
    const driftX = (idx % 2 === 0 ? -1 : 1) * (10 + (idx % 3) * 8);
    const sp: FloatingNoteSparkle = {
      id: `sp-${idx}-${performance.now()}`,
      midiNote: visualMidi,
      normalizedX: normalizedKeyCenterX(
        visualMidi,
        baseMidiRef.current,
        keySpanRef.current
      ),
      symbol,
      colorHex: sparkleColorHex(visualMidi, vibeRef.current),
      createdAt: performance.now(),
      driftX,
      isEcho,
    };
    setSparkles((prev) => [...prev.slice(-26), sp]);
  }, []);

  // Looper note capture helpers
  const syncLiveRecordingPreview = useCallback(() => {
    const openAsEvents: NoteEvent[] = openRecordedNotesRef.current.map((n) =>
      createNoteEvent({
        id: n.id,
        midiNote: n.audioNote,
        velocity: n.velocity,
        startBeat: n.startBeat,
        durationBeats: Math.max(
          0.25,
          recordingElapsedBeatsRef.current - n.startElapsedBeats
        ),
        instrumentVoice: n.voice,
      })
    );
    setLiveRecordingNotes([...finishedRecordedNotesRef.current, ...openAsEvents]);
  }, []);

  const recordLooperNoteOn = useCallback(
    (audioNote: number, velocity: number, voice: SynthVoice) => {
      if (
        recordingInstrumentRef.current === 'mySound' &&
        !projectRef.current.customSample
      ) {
        return;
      }
      if (countInBeatRef.current !== null) {
        // Forgiving pickup window near the end of beat 4
        if (countInProgressRef.current < 3.55) return;
        openRecordedNotesRef.current.push({
          id: generateId(),
          audioNote,
          velocity,
          startBeat: 0,
          startElapsedBeats: 0,
          voice,
        });
        syncLiveRecordingPreview();
        return;
      }

      if (!isRecordingRef.current) return;
      openRecordedNotesRef.current.push({
        id: generateId(),
        audioNote,
        velocity,
        startBeat: wrappedBeat(currentBeatRef.current),
        startElapsedBeats: recordingElapsedBeatsRef.current,
        voice,
      });
      syncLiveRecordingPreview();
    },
    [syncLiveRecordingPreview]
  );

  const recordLooperNoteOff = useCallback(
    (audioNote: number) => {
      const idx = openRecordedNotesRef.current.findIndex(
        (n) => n.audioNote === audioNote
      );
      if (idx === -1) return;
      const [open] = openRecordedNotesRef.current.splice(idx, 1);
      const rawDur = recordingElapsedBeatsRef.current - open.startElapsedBeats;
      const durationBeats = Math.min(TOTAL_LOOP_BEATS, Math.max(0.25, rawDur));
      finishedRecordedNotesRef.current.push(
        createNoteEvent({
          id: open.id,
          midiNote: open.audioNote,
          velocity: open.velocity,
          startBeat: open.startBeat,
          durationBeats,
          instrumentVoice: open.voice,
        })
      );
      syncLiveRecordingPreview();
    },
    [syncLiveRecordingPreview]
  );

  const closeAllOpenRecordedNotes = useCallback((atElapsedBeats: number) => {
    while (openRecordedNotesRef.current.length > 0) {
      const open = openRecordedNotesRef.current.shift()!;
      const rawDur = atElapsedBeats - open.startElapsedBeats;
      const durationBeats = Math.min(TOTAL_LOOP_BEATS, Math.max(0.25, rawDur));
      finishedRecordedNotesRef.current.push(
        createNoteEvent({
          id: open.id,
          midiNote: open.audioNote,
          velocity: open.velocity,
          startBeat: open.startBeat,
          durationBeats,
          instrumentVoice: open.voice,
        })
      );
    }
  }, []);

  const commitCurrentTake = useCallback(
    (instrument: FreePlayInstrument): FreePlayLayer | null => {
      const notes = [...finishedRecordedNotesRef.current].sort(
        (a, b) => a.startBeat - b.startBeat
      );
      openRecordedNotesRef.current = [];
      finishedRecordedNotesRef.current = [];
      isRecordingRef.current = false;
      countInBeatRef.current = null;
      recordingInstrumentRef.current = null;
      recordingElapsedBeatsRef.current = 0;

      setIsLoopRecording(false);
      setCountInBeat(null);
      setLiveRecordingNotes([]);

      if (notes.length === 0) return null;
      if (instrument === 'mySound' && !projectRef.current.customSample) {
        return null;
      }

      const meta = FreePlayInstrumentMeta[instrument];
      const num = nextLayerNumberRef.current++;
      const usedColors = new Set(layersRef.current.map((l) => l.colorHex));
      const colorHex =
        FREEPLAY_LAYER_COLORS.find((c) => !usedColors.has(c)) ??
        FREEPLAY_LAYER_COLORS[(num - 1) % FREEPLAY_LAYER_COLORS.length];

      const layerId = generateId();
      const taggedNotes = notes.map((n) => ({ ...n, layerID: layerId }));
      const newLayer: FreePlayLayer = {
        id: layerId,
        name: `${meta.shortName} ${num}`,
        shortLabel: meta.shortName,
        emoji:
          instrument === 'mySound' && projectRef.current.customSample
            ? projectRef.current.customSample.emoji
            : meta.emoji,
        colorHex,
        member: meta.member,
        voice: meta.synthVoice,
        notes: taggedNotes,
        isMuted: false,
      };

      const prevLayers = layersRef.current;
      const nextLayers = [...prevLayers, newLayer];
      updateLayers(nextLayers, { pushUndoSnapshot: prevLayers });
      showToast(
        `✨ Layer "${newLayer.name}" locked in (${notes.length} ${
          notes.length === 1 ? 'note' : 'notes'
        })!`
      );
      return newLayer;
    },
    [showToast, updateLayers]
  );

  const rebuildPlaybackVisuals = useCallback(() => {
    const base = baseMidiRef.current;
    const span = keySpanRef.current;
    const notes = new Set<number>();
    const layerIds = new Set<string>();
    for (const item of activePlaybackNotesRef.current) {
      notes.add(mappedVisibleNote(item.audioNote, base, span));
      layerIds.add(item.layerId);
    }
    setLoopPlaybackNotes(notes);
    setActiveLayerIds(layerIds);
  }, []);

  const releasePlaybackNotesForLayer = useCallback(
    (layerId?: string) => {
      const remaining: ActiveLoopPlaybackNote[] = [];
      for (const active of activePlaybackNotesRef.current) {
        if (!layerId || active.layerId === layerId) {
          releaseVoiceOff(active.member, active.audioNote);
        } else {
          remaining.push(active);
        }
      }
      activePlaybackNotesRef.current = remaining;
      rebuildPlaybackVisuals();
    },
    [rebuildPlaybackVisuals, releaseVoiceOff]
  );

  const pulseGrooveIndicator = useCallback(() => {
    setGroovePulseHit(true);
    if (groovePulseTimerRef.current !== null) {
      window.clearTimeout(groovePulseTimerRef.current);
    }
    groovePulseTimerRef.current = window.setTimeout(() => {
      setGroovePulseHit(false);
      groovePulseTimerRef.current = null;
    }, 110);
  }, []);

  const triggerGrooveSteps = useCallback(
    (fromBeat: number, toBeat: number) => {
      const mode = grooveModeRef.current;
      if (mode === 'off') return;
      const startStep = Math.floor(fromBeat * 2);
      const endStep = Math.floor(toBeat * 2);
      for (let step = startStep; step <= endStep; step++) {
        const stepBeat = step * 0.5;
        if (stepBeat < fromBeat || stepBeat >= toBeat) continue;
        const modStep = ((step % 8) + 8) % 8;
        if (step === lastGrooveStepRef.current) continue;
        lastGrooveStepRef.current = step;

        if (mode === 'softClick') {
          if (modStep === 0) {
            audioEngine.playDrum('clap', 68);
            pulseGrooveIndicator();
          } else if (modStep === 2 || modStep === 4 || modStep === 6) {
            audioEngine.playDrum('hihat', 56);
            pulseGrooveIndicator();
          }
        } else if (mode === 'miniBeat') {
          if (modStep === 0) {
            audioEngine.playDrum('kick', 94);
            audioEngine.playDrum('hihat', 60);
            pulseGrooveIndicator();
          } else if (modStep === 2) {
            audioEngine.playDrum('snare', 82);
            audioEngine.playDrum('hihat', 58);
            pulseGrooveIndicator();
          } else if (modStep === 4) {
            audioEngine.playDrum('kick', 90);
            audioEngine.playDrum('hihat', 60);
            pulseGrooveIndicator();
          } else if (modStep === 6) {
            audioEngine.playDrum('snare', 86);
            audioEngine.playDrum('clap', 64);
            audioEngine.playDrum('hihat', 60);
            pulseGrooveIndicator();
          } else {
            audioEngine.playDrum('hihat', 46);
          }
        }
      }
    },
    [audioEngine, pulseGrooveIndicator]
  );

  const triggerScheduledLayerNotes = useCallback(
    (lower: number, upper: number) => {
      if (upper <= lower) return;
      let triggeredAny = false;
      for (const layer of layersRef.current) {
        if (layer.isMuted) continue;
        for (const note of layer.notes) {
          if (note.startBeat >= lower && note.startBeat < upper) {
            triggerVoiceOn(
              layer.member,
              note.midiNote,
              note.velocity,
              layer.voice
            );
            activePlaybackNotesRef.current.push({
              layerId: layer.id,
              member: layer.member,
              audioNote: note.midiNote,
              remainingBeats: Math.max(0.125, note.durationBeats),
            });
            triggeredAny = true;
          }
        }
      }
      if (triggeredAny) {
        rebuildPlaybackVisuals();
      }
    },
    [rebuildPlaybackVisuals, triggerVoiceOn]
  );

  const resolveAudioNote = useCallback((visualNote: number): number => {
    const meta = FreePlayInstrumentMeta[instrumentRef.current];
    return transposedNote(visualNote, meta.onScreenAudioSemitoneOffset);
  }, []);

  const scheduleBounceEchoes = useCallback(
    (
      member: BandMember,
      voice: SynthVoice,
      audioNote: number,
      visualNote: number,
      velocity: number,
      now: number
    ) => {
      ECHO_DELAYS_MS.forEach((delayMs, idx) => {
        const vel = Math.max(
          20,
          Math.round(velocity * (ECHO_VELOCITY_FACTORS[idx] ?? 0.4))
        );
        pendingEchoesRef.current.push({
          dueAt: now + delayMs,
          member,
          voice,
          audioNote,
          visualNote,
          velocity: vel,
        });
      });
    },
    []
  );

  const releaseActiveArpVoice = useCallback(() => {
    const active = activeArpVoiceRef.current;
    if (!active) return;
    activeArpVoiceRef.current = null;
    releaseVoiceOff(active.member, active.audioNote);
    recordLooperNoteOff(active.audioNote);
    syncActiveVisualNotes();
  }, [recordLooperNoteOff, releaseVoiceOff, syncActiveVisualNotes]);

  const fireArpStep = useCallback(
    (now: number) => {
      const roots = heldArpRootsRef.current;
      if (roots.length === 0) {
        releaseActiveArpVoice();
        return;
      }
      const pattern = arpeggioPattern(roots);
      if (pattern.length === 0) return;

      releaseActiveArpVoice();

      const stepIdx = arpStepIndexRef.current % pattern.length;
      arpStepIndexRef.current = stepIdx + 1;
      const visualNote = pattern[stepIdx];
      const meta = FreePlayInstrumentMeta[instrumentRef.current];
      const audioNote = resolveAudioNote(visualNote);
      const stepMs = Math.round(
        Math.max(105, Math.min(260, 160 * (110 / projectRef.current.bpm)))
      );

      triggerVoiceOn(meta.member, audioNote, 102, meta.synthVoice);
      recordLooperNoteOn(audioNote, 102, meta.synthVoice);
      activeArpVoiceRef.current = {
        member: meta.member,
        audioNote,
        visualNote,
        releaseAt: now + stepMs * 0.85,
      };
      arpNextStepAtRef.current = now + stepMs;

      setLiveBadgeText(`✨ Arp · ${noteNameWithOctave(visualNote)}`);
      spawnSparkle(visualNote, false);
      syncActiveVisualNotes();

      if (echoRef.current) {
        scheduleBounceEchoes(
          meta.member,
          meta.synthVoice,
          audioNote,
          visualNote,
          82,
          now
        );
      }
    },
    [
      recordLooperNoteOn,
      releaseActiveArpVoice,
      resolveAudioNote,
      scheduleBounceEchoes,
      spawnSparkle,
      syncActiveVisualNotes,
      triggerVoiceOn,
    ]
  );

  const releaseAllLiveNotes = useCallback(() => {
    // Release held bindings
    heldBindingsRef.current.forEach((binding) => {
      for (const audioNote of binding.audioNotes) {
        releaseVoiceOff(binding.member, audioNote);
        recordLooperNoteOff(audioNote);
      }
      for (const visualNote of binding.visualNotes) {
        removeVisualHold(visualNote);
      }
    });
    heldBindingsRef.current.clear();

    // Release arp
    heldArpRootsRef.current = [];
    arpStepIndexRef.current = 0;
    releaseActiveArpVoice();

    // Flush pending sustains
    for (const sus of pendingSustainRef.current) {
      releaseVoiceOff(sus.member, sus.audioNote);
      removeVisualHold(sus.visualNote);
    }
    pendingSustainRef.current = [];

    // Flush pending echoes
    pendingEchoesRef.current = [];
    for (const off of pendingEchoOffsRef.current) {
      releaseVoiceOff(off.member, off.audioNote);
    }
    pendingEchoOffsRef.current = [];

    visualHoldCountsRef.current.clear();
    syncActiveVisualNotes();
  }, [
    recordLooperNoteOff,
    releaseActiveArpVoice,
    releaseVoiceOff,
    removeVisualHold,
    syncActiveVisualNotes,
  ]);

  // 60fps Master Scheduler Loop
  const ensureLoopRunning = useCallback(() => {
    if (rafIdRef.current !== null) return;
    lastFrameTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dtMs = Math.min(80, Math.max(0, now - lastFrameTimeRef.current));
      lastFrameTimeRef.current = now;
      const dtSec = dtMs / 1000;
      const bpm = projectRef.current.bpm;

      // 1. Looper Count-In & Playback
      if (countInBeatRef.current !== null) {
        const deltaBeats = dtSec * (bpm / 60);
        countInProgressRef.current += deltaBeats;
        const nextBeatNum = Math.floor(countInProgressRef.current) + 1;
        if (nextBeatNum <= 4 && nextBeatNum > countInBeatRef.current) {
          countInBeatRef.current = nextBeatNum;
          setCountInBeat(nextBeatNum);
          audioEngine.playDrum(
            nextBeatNum === 4 ? 'clap' : 'hihat',
            nextBeatNum === 4 ? 100 : 80
          );
          pulseGrooveIndicator();
        }
        if (countInProgressRef.current >= 4) {
          const overflow = countInProgressRef.current - 4;
          countInBeatRef.current = null;
          isRecordingRef.current = true;
          isPlayingRef.current = true;
          currentBeatRef.current = 0;
          lastGrooveStepRef.current = -1;
          setCountInBeat(null);
          setIsLoopRecording(true);
          setIsLoopPlaying(true);
          const initialStep = Math.max(0.001, overflow);
          triggerScheduledLayerNotes(0, initialStep);
          triggerGrooveSteps(0, initialStep);
          currentBeatRef.current = initialStep;
          setCurrentBeat(initialStep);
        }
      } else if (isPlayingRef.current) {
        const deltaBeats = dtSec * (bpm / 60);

        // Decrement active loop playback notes
        if (activePlaybackNotesRef.current.length > 0) {
          const stillActive: ActiveLoopPlaybackNote[] = [];
          let changed = false;
          for (const item of activePlaybackNotesRef.current) {
            item.remainingBeats -= deltaBeats;
            if (item.remainingBeats <= 0) {
              releaseVoiceOff(item.member, item.audioNote);
              changed = true;
            } else {
              stillActive.push(item);
            }
          }
          activePlaybackNotesRef.current = stillActive;
          if (changed) rebuildPlaybackVisuals();
        }

        const prevBeat = currentBeatRef.current;
        const rawNext = prevBeat + deltaBeats;
        if (rawNext < TOTAL_LOOP_BEATS) {
          triggerScheduledLayerNotes(prevBeat, rawNext);
          triggerGrooveSteps(prevBeat, rawNext);
          currentBeatRef.current = rawNext;
        } else {
          triggerScheduledLayerNotes(prevBeat, TOTAL_LOOP_BEATS);
          triggerGrooveSteps(prevBeat, TOTAL_LOOP_BEATS);
          const wrapped = rawNext % TOTAL_LOOP_BEATS;
          lastGrooveStepRef.current = -1;
          if (wrapped > 0) {
            triggerScheduledLayerNotes(0, wrapped);
            triggerGrooveSteps(0, wrapped);
          }
          currentBeatRef.current = wrapped;
        }
        setCurrentBeat(currentBeatRef.current);

        // Advance active recording span (auto-commit at 16 beats)
        if (isRecordingRef.current) {
          recordingElapsedBeatsRef.current += deltaBeats;
          if (openRecordedNotesRef.current.length > 0) {
            syncLiveRecordingPreview();
          }
          if (recordingElapsedBeatsRef.current >= TOTAL_LOOP_BEATS) {
            closeAllOpenRecordedNotes(TOTAL_LOOP_BEATS);
            const recInst = recordingInstrumentRef.current;
            if (recInst && finishedRecordedNotesRef.current.length > 0) {
              commitCurrentTake(recInst);
            } else {
              isRecordingRef.current = false;
              recordingInstrumentRef.current = null;
              recordingElapsedBeatsRef.current = 0;
              setIsLoopRecording(false);
              setLiveRecordingNotes([]);
              showToast('Tap 🔴 Rec Layer and play keys to record a loop!');
            }
          }
        }
      }

      // 2. Rainbow Arp clock
      if (
        activeArpVoiceRef.current &&
        now >= activeArpVoiceRef.current.releaseAt
      ) {
        releaseActiveArpVoice();
      }
      if (
        playModeRef.current === 'rainbowArp' &&
        heldArpRootsRef.current.length > 0 &&
        now >= arpNextStepAtRef.current
      ) {
        fireArpStep(now);
      }

      // 3. Fire due Bounce Echoes
      if (pendingEchoesRef.current.length > 0) {
        const remaining: PendingEcho[] = [];
        for (const echo of pendingEchoesRef.current) {
          if (now >= echo.dueAt) {
            triggerVoiceOn(
              echo.member,
              echo.audioNote,
              echo.velocity,
              echo.voice
            );
            pendingEchoOffsRef.current.push({
              dueAt: now + ECHO_NOTE_DURATION_MS,
              member: echo.member,
              audioNote: echo.audioNote,
            });
            spawnSparkle(echo.visualNote, true);
          } else {
            remaining.push(echo);
          }
        }
        pendingEchoesRef.current = remaining;
      }

      // 4. Release finished Echoes
      if (pendingEchoOffsRef.current.length > 0) {
        const remaining: PendingEchoOff[] = [];
        for (const off of pendingEchoOffsRef.current) {
          if (now >= off.dueAt) {
            releaseVoiceOff(off.member, off.audioNote);
          } else {
            remaining.push(off);
          }
        }
        pendingEchoOffsRef.current = remaining;
      }

      // 5. Release expired Sustain notes
      if (pendingSustainRef.current.length > 0) {
        const remaining: PendingSustainOff[] = [];
        for (const sus of pendingSustainRef.current) {
          if (now >= sus.dueAt) {
            releaseVoiceOff(sus.member, sus.audioNote);
            removeVisualHold(sus.visualNote);
          } else {
            remaining.push(sus);
          }
        }
        pendingSustainRef.current = remaining;
      }

      // 6. Prune expired sparkles
      setSparkles((prev) => {
        if (prev.length === 0) return prev;
        const filtered = prev.filter(
          (sp) => now - sp.createdAt < SPARKLE_LIFETIME_MS
        );
        return filtered.length === prev.length ? prev : filtered;
      });

      const needsMoreFrames =
        isPlayingRef.current ||
        countInBeatRef.current !== null ||
        heldArpRootsRef.current.length > 0 ||
        activeArpVoiceRef.current !== null ||
        pendingEchoesRef.current.length > 0 ||
        pendingEchoOffsRef.current.length > 0 ||
        pendingSustainRef.current.length > 0;

      if (needsMoreFrames) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [
    audioEngine,
    closeAllOpenRecordedNotes,
    commitCurrentTake,
    fireArpStep,
    pulseGrooveIndicator,
    rebuildPlaybackVisuals,
    releaseActiveArpVoice,
    releaseVoiceOff,
    removeVisualHold,
    showToast,
    spawnSparkle,
    syncLiveRecordingPreview,
    triggerGrooveSteps,
    triggerScheduledLayerNotes,
    triggerVoiceOn,
  ]);

  // Prune sparkles on a gentle timer when RAF is otherwise idle
  useEffect(() => {
    if (sparkles.length === 0 || rafIdRef.current !== null) return;
    const id = window.setTimeout(() => {
      const now = performance.now();
      setSparkles((prev) =>
        prev.filter((sp) => now - sp.createdAt < SPARKLE_LIFETIME_MS)
      );
    }, 320);
    return () => window.clearTimeout(id);
  }, [sparkles]);

  // Unified Note On / Note Off from On-Screen Touch or Computer Keyboard
  const handleLiveNoteOn = useCallback(
    (
      visualNote: number,
      velocity: number,
      source: FreePlayInputSource
    ) => {
      void audioEngine.unlock();
      const now = performance.now();
      micSuppressUntilRef.current = now + 520;

      const instrument = instrumentRef.current;
      const meta = FreePlayInstrumentMeta[instrument];
      const mode = playModeRef.current;
      const bindingKey = `${source}:${visualNote}`;

      if (instrument === 'mySound' && !projectRef.current.customSample) {
        setLiveChordName(null);
        setLiveBadgeText("🎙️ Tap 'Record My Sound' above first!");
        triggerHighlightSampleRecord();
        return;
      }

      if (mode === 'single') {
        const audioNote = resolveAudioNote(visualNote);
        heldBindingsRef.current.set(bindingKey, {
          member: meta.member,
          audioNotes: [audioNote],
          visualNotes: [visualNote],
        });
        triggerVoiceOn(meta.member, audioNote, velocity, meta.synthVoice);
        recordLooperNoteOn(audioNote, velocity, meta.synthVoice);
        addVisualHold(visualNote);
        setLiveChordName(null);
        setLiveBadgeText(`${meta.emoji} ${noteNameWithOctave(visualNote)}`);
        spawnSparkle(visualNote, false);

        if (echoRef.current) {
          scheduleBounceEchoes(
            meta.member,
            meta.synthVoice,
            audioNote,
            visualNote,
            velocity,
            now
          );
        }
      } else if (mode === 'autoChord') {
        const visualTriad = diatonicTriad(visualNote);
        const audioTriad = visualTriad.map((n) => resolveAudioNote(n));
        heldBindingsRef.current.set(bindingKey, {
          member: meta.member,
          audioNotes: audioTriad,
          visualNotes: visualTriad,
        });
        const chordLabel = diatonicChordName(visualNote);
        setLiveChordName(chordLabel);
        setLiveBadgeText(`${meta.emoji} ${noteNameWithOctave(visualNote)}`);

        visualTriad.forEach((vNote, idx) => {
          const aNote = audioTriad[idx];
          const vel = idx === 0 ? velocity : Math.max(60, velocity - 12);
          triggerVoiceOn(meta.member, aNote, vel, meta.synthVoice);
          recordLooperNoteOn(aNote, vel, meta.synthVoice);
          addVisualHold(vNote);
          spawnSparkle(vNote, false);

          if (echoRef.current) {
            scheduleBounceEchoes(
              meta.member,
              meta.synthVoice,
              aNote,
              vNote,
              vel,
              now
            );
          }
        });
      } else {
        // Rainbow Arp
        const wasEmpty = heldArpRootsRef.current.length === 0;
        if (!heldArpRootsRef.current.includes(visualNote)) {
          heldArpRootsRef.current = [...heldArpRootsRef.current, visualNote];
        }
        setLiveChordName(null);
        if (wasEmpty) {
          arpStepIndexRef.current = 0;
          fireArpStep(now);
        }
      }

      ensureLoopRunning();
    },
    [
      addVisualHold,
      audioEngine,
      ensureLoopRunning,
      fireArpStep,
      recordLooperNoteOn,
      resolveAudioNote,
      scheduleBounceEchoes,
      spawnSparkle,
      triggerHighlightSampleRecord,
      triggerVoiceOn,
    ]
  );

  const handleLiveNoteOff = useCallback(
    (visualNote: number, source: FreePlayInputSource) => {
      const now = performance.now();
      const bindingKey = `${source}:${visualNote}`;

      if (playModeRef.current === 'rainbowArp') {
        heldArpRootsRef.current = heldArpRootsRef.current.filter(
          (n) => n !== visualNote
        );
        if (heldArpRootsRef.current.length === 0) {
          releaseActiveArpVoice();
        }
      }

      const binding = heldBindingsRef.current.get(bindingKey);
      if (!binding) return;
      heldBindingsRef.current.delete(bindingKey);

      if (sustainRef.current) {
        binding.audioNotes.forEach((audioNote, idx) => {
          const vNote = binding.visualNotes[idx] ?? visualNote;
          recordLooperNoteOff(audioNote);
          pendingSustainRef.current.push({
            dueAt: now + SUSTAIN_HOLD_MS,
            member: binding.member,
            audioNote,
            visualNote: vNote,
          });
        });
        ensureLoopRunning();
      } else {
        binding.audioNotes.forEach((audioNote, idx) => {
          const vNote = binding.visualNotes[idx] ?? visualNote;
          releaseVoiceOff(binding.member, audioNote);
          recordLooperNoteOff(audioNote);
          removeVisualHold(vNote);
        });
      }
    },
    [
      ensureLoopRunning,
      recordLooperNoteOff,
      releaseActiveArpVoice,
      releaseVoiceOff,
      removeVisualHold,
    ]
  );

  // Instrument & mode switches
  const handleSelectInstrument = useCallback(
    (instrument: FreePlayInstrument) => {
      if (instrument === instrumentRef.current) return;
      releaseAllLiveNotes();
      setSelectedInstrument(instrument);
      const meta = FreePlayInstrumentMeta[instrument];
      setLiveBadgeText(`${meta.emoji} ${meta.displayName}`);
    },
    [releaseAllLiveNotes]
  );

  const handleSetPlayMode = useCallback(
    (mode: FreePlayMode) => {
      if (mode === playModeRef.current) return;
      releaseAllLiveNotes();
      setPlayMode(mode);
      if (mode !== 'autoChord') {
        setLiveChordName(null);
      }
    },
    [releaseAllLiveNotes]
  );

  const handleShiftOctave = useCallback(
    (delta: number) => {
      const next = clampedOctaveShift(octaveShift + delta);
      if (next === octaveShift) return;
      releaseAllLiveNotes();
      setOctaveShift(next);
    },
    [octaveShift, releaseAllLiveNotes]
  );

  const handleSetKeySpan = useCallback(
    (span: FreePlayKeySpan) => {
      if (span === keySpan) return;
      releaseAllLiveNotes();
      setKeySpan(span);
    },
    [keySpan, releaseAllLiveNotes]
  );

  const handleToggleSustain = useCallback(() => {
    setSustainEnabled((prev) => {
      const next = !prev;
      if (!next) {
        for (const sus of pendingSustainRef.current) {
          releaseVoiceOff(sus.member, sus.audioNote);
          removeVisualHold(sus.visualNote);
        }
        pendingSustainRef.current = [];
      }
      return next;
    });
  }, [releaseVoiceOff, removeVisualHold]);

  const handleToggleEcho = useCallback(() => {
    setEchoEnabled((prev) => {
      const next = !prev;
      if (!next) {
        pendingEchoesRef.current = [];
      }
      return next;
    });
  }, []);

  const handleSetGrooveMode = useCallback(
    (mode: FreePlayGrooveMode) => {
      void audioEngine.unlock();
      setGrooveMode(mode);
      grooveModeRef.current = mode;

      if (mode !== 'off' && !isPlayingRef.current && countInBeatRef.current === null) {
        audioEngine.stopTransport();
        isPlayingRef.current = true;
        currentBeatRef.current = 0;
        lastGrooveStepRef.current = -1;
        setIsLoopPlaying(true);
        setCurrentBeat(0);
        ensureLoopRunning();
      } else if (
        mode === 'off' &&
        isPlayingRef.current &&
        !isRecordingRef.current &&
        layersRef.current.length === 0
      ) {
        releasePlaybackNotesForLayer();
        isPlayingRef.current = false;
        currentBeatRef.current = 0;
        lastGrooveStepRef.current = -1;
        setIsLoopPlaying(false);
        setCurrentBeat(0);
      }
    },
    [audioEngine, ensureLoopRunning, releasePlaybackNotesForLayer]
  );

  // Looper Controls
  const stopLooper = useCallback(() => {
    if (isRecordingRef.current || countInBeatRef.current !== null) {
      openRecordedNotesRef.current = [];
      finishedRecordedNotesRef.current = [];
      isRecordingRef.current = false;
      countInBeatRef.current = null;
      recordingInstrumentRef.current = null;
      recordingElapsedBeatsRef.current = 0;
      setIsLoopRecording(false);
      setCountInBeat(null);
      setLiveRecordingNotes([]);
    }
    releasePlaybackNotesForLayer();
    isPlayingRef.current = false;
    currentBeatRef.current = 0;
    lastGrooveStepRef.current = -1;
    setIsLoopPlaying(false);
    setCurrentBeat(0);
  }, [releasePlaybackNotesForLayer]);

  const handleToggleLooperPlay = useCallback(() => {
    void audioEngine.unlock();
    if (isPlayingRef.current || countInBeatRef.current !== null) {
      if (isRecordingRef.current) {
        closeAllOpenRecordedNotes(recordingElapsedBeatsRef.current);
        if (recordingInstrumentRef.current) {
          commitCurrentTake(recordingInstrumentRef.current);
        }
      }
      stopLooper();
    } else {
      audioEngine.stopTransport();
      isPlayingRef.current = true;
      currentBeatRef.current = 0;
      lastGrooveStepRef.current = -1;
      setIsLoopPlaying(true);
      setCurrentBeat(0);
      ensureLoopRunning();
    }
  }, [
    audioEngine,
    closeAllOpenRecordedNotes,
    commitCurrentTake,
    ensureLoopRunning,
    stopLooper,
  ]);

  const handleToggleLooperRecord = useCallback(() => {
    void audioEngine.unlock();
    if (isRecordingRef.current || countInBeatRef.current !== null) {
      closeAllOpenRecordedNotes(recordingElapsedBeatsRef.current);
      const inst = recordingInstrumentRef.current;
      if (inst && finishedRecordedNotesRef.current.length > 0) {
        commitCurrentTake(inst);
      } else {
        const wasPlaying = isPlayingRef.current;
        openRecordedNotesRef.current = [];
        finishedRecordedNotesRef.current = [];
        isRecordingRef.current = false;
        countInBeatRef.current = null;
        recordingInstrumentRef.current = null;
        recordingElapsedBeatsRef.current = 0;
        setIsLoopRecording(false);
        setCountInBeat(null);
        setLiveRecordingNotes([]);
        if (!wasPlaying) {
          setIsLoopPlaying(false);
          setCurrentBeat(0);
        }
      }
      return;
    }

    if (instrumentRef.current === 'mySound' && !projectRef.current.customSample) {
      showToast('🎙️ Record a sound first (or pick Piano / Keytar) before looping!');
      triggerHighlightSampleRecord();
      return;
    }

    if (layersRef.current.length >= FREEPLAY_MAX_LAYERS) {
      showToast(
        `All ${FREEPLAY_MAX_LAYERS} layers are full! Tap × on a layer to make room.`
      );
      return;
    }

    audioEngine.stopTransport();
    recordingInstrumentRef.current = instrumentRef.current;
    openRecordedNotesRef.current = [];
    finishedRecordedNotesRef.current = [];
    recordingElapsedBeatsRef.current = 0;
    setLiveRecordingNotes([]);

    if (isPlayingRef.current) {
      // Instant layer add locked to the running loop!
      countInBeatRef.current = null;
      isRecordingRef.current = true;
      setCountInBeat(null);
      setIsLoopRecording(true);
    } else {
      // Friendly 4-beat count-in
      countInProgressRef.current = 0;
      countInBeatRef.current = 1;
      isRecordingRef.current = false;
      setCountInBeat(1);
      setIsLoopRecording(false);
      audioEngine.playDrum('clap', 96);
      pulseGrooveIndicator();
    }

    ensureLoopRunning();
  }, [
    audioEngine,
    closeAllOpenRecordedNotes,
    commitCurrentTake,
    ensureLoopRunning,
    pulseGrooveIndicator,
    showToast,
    triggerHighlightSampleRecord,
  ]);

  const handleUndoLayer = useCallback(() => {
    if (undoStackRef.current.length > 0) {
      const prev = undoStackRef.current[undoStackRef.current.length - 1];
      undoStackRef.current = undoStackRef.current.slice(0, -1);
      setUndoDepth(undoStackRef.current.length);
      releasePlaybackNotesForLayer();
      updateLayers(prev);
      if (prev.length > 0) {
        showToast(
          `↩ Restored ${prev.length} ${prev.length === 1 ? 'layer' : 'layers'}!`
        );
      }
      return;
    }
    if (layersRef.current.length === 0) return;
    const removed = layersRef.current[layersRef.current.length - 1];
    releasePlaybackNotesForLayer(removed.id);
    const next = layersRef.current.slice(0, -1);
    updateLayers(next);
  }, [releasePlaybackNotesForLayer, showToast, updateLayers]);

  const handleClearAllLayers = useCallback(() => {
    const prevLayers = layersRef.current;
    stopLooper();
    if (prevLayers.length > 0) {
      updateLayers([], { pushUndoSnapshot: prevLayers });
      showToast('Cleared all layers — tap ↩ Undo to bring them back!');
    } else {
      updateLayers([]);
    }
  }, [showToast, stopLooper, updateLayers]);

  const handleToggleMuteLayer = useCallback(
    (layerId: string) => {
      const next = layersRef.current.map((layer) => {
        if (layer.id !== layerId) return layer;
        const willMute = !layer.isMuted;
        if (willMute) {
          releasePlaybackNotesForLayer(layerId);
        }
        return { ...layer, isMuted: willMute };
      });
      updateLayers(next);
    },
    [releasePlaybackNotesForLayer, updateLayers]
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      const prevLayers = layersRef.current;
      releasePlaybackNotesForLayer(layerId);
      const next = prevLayers.filter((l) => l.id !== layerId);
      updateLayers(next, { pushUndoSnapshot: prevLayers });
    },
    [releasePlaybackNotesForLayer, updateLayers]
  );

  const handleSendToBandStudio = useCallback(() => {
    // Commit active take first if kid is mid-recording
    if (isRecordingRef.current || countInBeatRef.current !== null) {
      closeAllOpenRecordedNotes(recordingElapsedBeatsRef.current);
      if (
        recordingInstrumentRef.current &&
        finishedRecordedNotesRef.current.length > 0
      ) {
        commitCurrentTake(recordingInstrumentRef.current);
      }
    }

    const nonEmptyLayers = layersRef.current.filter((l) => l.notes.length > 0);
    if (nonEmptyLayers.length === 0) return;

    const audibleLayers = nonEmptyLayers.filter((l) => !l.isMuted);
    if (audibleLayers.length === 0) {
      showToast('Unmute at least one layer to send it to the band!');
      return;
    }

    stopLooper();
    releaseAllLiveNotes();

    const exportLayers: FreePlayLayer[] = audibleLayers.map((layer) => ({
      ...layer,
      notes: [...layer.notes]
        .map((n) => ({ ...n, id: generateId(), instrumentVoice: layer.voice }))
        .sort((a, b) => a.startBeat - b.startBeat),
    }));

    const totalExported = exportLayers.reduce(
      (sum, layer) => sum + layer.notes.length,
      0
    );
    if (totalExported === 0) return;

    if (onSendLayersToStudio) {
      onSendLayersToStudio(exportLayers);
    } else {
      const bassLayers = exportLayers.filter((l) => l.member === 'bassBear');
      const synthLayers = exportLayers.filter((l) => l.member === 'synthUnicorn');

      const bassNotes = bassLayers
        .flatMap((l) => l.notes.map((n) => ({ ...n, layerID: null })))
        .sort((a, b) => a.startBeat - b.startBeat);
      const synthNotes = synthLayers
        .flatMap((l) => l.notes.map((n) => ({ ...n, layerID: null })))
        .sort((a, b) => a.startBeat - b.startBeat);

      if (onSendToStudio) {
        if (bassNotes.length > 0) {
          onSendToStudio(
            bassNotes,
            'bassBear',
            'funkyPiano',
            bassLayers.length === 1
              ? `Free Play · ${bassLayers[0].name}`
              : 'Free Play · Bass'
          );
        }
        if (synthNotes.length > 0) {
          const primaryVoice =
            synthLayers[synthLayers.length - 1]?.voice ?? 'sparkleKeytar';
          onSendToStudio(
            synthNotes,
            'synthUnicorn',
            primaryVoice,
            synthLayers.length === 1
              ? `Free Play · ${synthLayers[0].name}`
              : 'Free Play · Keys'
          );
        }
      } else {
        let updatedProject = projectRef.current;
        for (const layer of exportLayers) {
          const existing =
            layer.member === 'bassBear'
              ? updatedProject.bassNotes
              : updatedProject.synthNotes;
          updatedProject = addRecordedLayer(updatedProject, layer.member, [
            ...existing,
            ...layer.notes.map((n) => ({ ...n, layerID: null })),
          ]);
          if (layer.member === 'synthUnicorn') {
            updatedProject = {
              ...updatedProject,
              synthVoice: layer.voice,
            };
          }
        }
        onProjectChange(updatedProject);
      }
    }

    showToast(
      exportLayers.length > 1
        ? `🎸 Sent ${exportLayers.length} layers (${totalExported} notes) to Band Studio!`
        : `🎸 Sent ${totalExported} ${totalExported === 1 ? 'note' : 'notes'} to Band Studio!`
    );
  }, [
    closeAllOpenRecordedNotes,
    commitCurrentTake,
    onProjectChange,
    onSendLayersToStudio,
    onSendToStudio,
    releaseAllLiveNotes,
    showToast,
    stopLooper,
  ]);

  // My Sound Quick Record Handler
  const isFinalizingSampleRef = useRef<boolean>(false);

  const finalizeMySoundRecording = useCallback(async () => {
    if (isFinalizingSampleRef.current) return;
    isFinalizingSampleRef.current = true;
    try {
      const result = await audioEngine.stopCustomSampleRecording();
      if (result) {
        await audioEngine.loadCustomSampleBuffer(
          result.metadata,
          result.trimmedBlob
        );
        const preset: SavedSampleRecord = {
          ...result.metadata,
          blobId: result.metadata.filename,
          rawBlobId: result.metadata.rawFilename ?? null,
          savedAt: new Date().toISOString(),
        };
        try {
          await saveCustomSamplePreset(preset, result.trimmedBlob, result.rawBlob);
          await refreshSavedSampleCount();
        } catch {
          // Ignore storage quota errors gracefully
        }
        onProjectChange({
          ...projectRef.current,
          customSample: result.metadata,
          synthVoice: 'customSampler',
          updatedAt: new Date().toISOString(),
        });
        showToast('🎙️ Your sound is ready! Tap the keys to hear it pitch-shift!');
      } else {
        const issue = audioEngine.getState().customSampleIssue;
        showToast(
          issue ?? 'No sound captured — check mic permission and try again!'
        );
      }
    } finally {
      isSamplingLocallyRef.current = false;
      isFinalizingSampleRef.current = false;
    }
  }, [audioEngine, onProjectChange, refreshSavedSampleCount, showToast]);

  const handleToggleMySoundRecord = useCallback(async () => {
    void audioEngine.unlock();
    setHighlightSampleRecordBtn(false);

    if (engineSnap.isWaitingForMicPermission) {
      isSamplingLocallyRef.current = false;
      audioEngine.cancelCustomSampleRecording?.();
      return;
    }

    if (engineSnap.isSamplingCustomSound) {
      await finalizeMySoundRecording();
      return;
    }

    isSamplingLocallyRef.current = true;
    try {
      await audioEngine.startCustomSampleRecording(3.5);
    } catch {
      isSamplingLocallyRef.current = false;
      showToast('Could not open the microphone right now.');
    }
  }, [
    audioEngine,
    engineSnap.isSamplingCustomSound,
    engineSnap.isWaitingForMicPermission,
    finalizeMySoundRecording,
    showToast,
  ]);

  // Auto-finalize when max sample recording duration completes
  useEffect(() => {
    if (
      engineSnap.isSamplingCustomSound &&
      engineSnap.sampleRecordingProgress >= 1
    ) {
      void finalizeMySoundRecording();
    }
  }, [
    engineSnap.isSamplingCustomSound,
    engineSnap.sampleRecordingProgress,
    finalizeMySoundRecording,
  ]);

  // Surface any sample capture issue gently
  useEffect(() => {
    if (
      engineSnap.customSampleIssue &&
      !engineSnap.isSamplingCustomSound &&
      !engineSnap.isWaitingForMicPermission
    ) {
      isSamplingLocallyRef.current = false;
      if (selectedInstrument === 'mySound') {
        showToast(engineSnap.customSampleIssue);
      }
    }
  }, [
    engineSnap.customSampleIssue,
    engineSnap.isSamplingCustomSound,
    engineSnap.isWaitingForMicPermission,
    selectedInstrument,
    showToast,
  ]);

  // Optional Listen-to-My-Piano Microphone Toggle
  const handleToggleMicPitch = useCallback(async () => {
    if (micStatus === 'listening' || micStatus === 'starting') {
      audioEngine.stopMicPitchListener();
      setMicStatus('off');
      setMicMessage(null);
      micActiveMidiRef.current = null;
      setMicActiveNote(null);
      syncActiveVisualNotes();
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
          if (!Number.isFinite(event.midiNote) || event.confidence < 0.55) return;

          const rounded = Math.min(127, Math.max(0, Math.round(event.midiNote)));
          const prev = micActiveMidiRef.current;

          if (prev !== rounded) {
            if (prev !== null) {
              recordLooperNoteOff(prev);
            }
            micActiveMidiRef.current = rounded;
            setMicActiveNote(rounded);
            setLiveBadgeText(`🎤 ${noteNameWithOctave(rounded)}`);
            spawnSparkle(rounded, false);
            const meta = FreePlayInstrumentMeta[instrumentRef.current];
            if (
              !(
                instrumentRef.current === 'mySound' &&
                !projectRef.current.customSample
              )
            ) {
              recordLooperNoteOn(rounded, 100, meta.synthVoice);
            }
            syncActiveVisualNotes();
          }

          if (micHoldTimerRef.current !== null) {
            window.clearTimeout(micHoldTimerRef.current);
          }
          micHoldTimerRef.current = window.setTimeout(() => {
            if (micActiveMidiRef.current !== null) {
              recordLooperNoteOff(micActiveMidiRef.current);
              micActiveMidiRef.current = null;
              setMicActiveNote(null);
              syncActiveVisualNotes();
            }
            micHoldTimerRef.current = null;
          }, 360);
        },
        (status, message) => {
          setMicStatus(status);
          if (status === 'listening') {
            setMicMessage(
              message ??
                '🎤 Listening! Play a real or toy piano, or sing to light up the keys!'
            );
          } else if (status === 'off') {
            setMicMessage(null);
          } else {
            setMicMessage(
              message ?? 'Microphone listening is unavailable right now.'
            );
          }
        }
      );
    } catch {
      setMicStatus('unavailable');
      setMicMessage('Could not start the microphone — check browser mic permissions.');
    }
  }, [
    audioEngine,
    micStatus,
    recordLooperNoteOff,
    recordLooperNoteOn,
    spawnSparkle,
    syncActiveVisualNotes,
  ]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (groovePulseTimerRef.current !== null) {
        window.clearTimeout(groovePulseTimerRef.current);
      }
      if (sampleHighlightTimerRef.current !== null) {
        window.clearTimeout(sampleHighlightTimerRef.current);
      }
      if (micHoldTimerRef.current !== null) {
        window.clearTimeout(micHoldTimerRef.current);
      }
      if (isSamplingLocallyRef.current) {
        isSamplingLocallyRef.current = false;
        audioEngine.cancelCustomSampleRecording?.();
      }
      releaseAllLiveNotes();
      releasePlaybackNotesForLayer();
      audioEngine.stopMicPitchListener();
    };
  }, [audioEngine, releaseAllLiveNotes, releasePlaybackNotesForLayer]);

  const rootStyle = useMemo(
    () =>
      ({
        '--fp-ink': palette.ink,
        '--fp-card': palette.cardSurface,
        '--fp-card-alt': palette.cardSecondary,
        '--fp-text': palette.primaryText,
        '--fp-muted': palette.secondaryText,
        '--fp-accent': palette.accent,
        '--fp-accent-2': palette.secondaryAccent,
        '--fp-header-text': vibe === 'cozyCraft' ? palette.ink : '#FFFDF7',
      }) as CSSProperties,
    [palette, vibe]
  );

  const liveRecordingColor =
    FREEPLAY_LAYER_COLORS[layers.length % FREEPLAY_LAYER_COLORS.length];

  const octaveDisplay =
    keySpan === 'oneOctave'
      ? octaveBadgeLabel(octaveShift)
      : rangeLabel(octaveShift, keySpan);

  // Active chips shown on the Modes & FX pill when collapsed
  const activeModeChips = useMemo(() => {
    const chips: string[] = [];
    if (playMode === 'autoChord') chips.push('🌈 Auto-Chord');
    if (playMode === 'rainbowArp') chips.push('✨ Arp');
    if (sustainEnabled) chips.push('🎵 Sustain');
    if (echoEnabled) chips.push('✨ Echo');
    if (grooveMode === 'softClick') chips.push('🥁 Click');
    if (grooveMode === 'miniBeat') chips.push('🥁 Mini Beat');
    if (micStatus === 'listening') {
      chips.push(
        micActiveNote !== null
          ? `🎤 ${noteNameWithOctave(micActiveNote)}`
          : '🎤 Mic'
      );
    }
    if (octaveShift !== 0) chips.push(octaveBadgeLabel(octaveShift));
    return chips;
  }, [
    echoEnabled,
    grooveMode,
    micActiveNote,
    micStatus,
    octaveShift,
    playMode,
    sustainEnabled,
  ]);

  return (
    <div className="fp-root" data-vibe={vibe} style={rootStyle}>
      {/* 1. Header + 6-Voice Instrument Picker + 1-Tap Modes & FX Toggle */}
      <div className="fp-topbar">
        <div className="fp-title-group">
          <span className="fp-title-emoji" aria-hidden="true">
            🎹
          </span>
          <h2 className="fp-title">Free Play</h2>
        </div>

        <div
          className="fp-instruments-scroll"
          role="radiogroup"
          aria-label="Free Play Instruments"
        >
          {ALL_FREEPLAY_INSTRUMENTS.map((instId) => {
            const meta = FreePlayInstrumentMeta[instId];
            const isSelected = selectedInstrument === instId;
            const customSample = project.customSample;
            const label =
              instId === 'mySound' && customSample
                ? customSample.name.length <= 12
                  ? customSample.name
                  : 'My Sound'
                : meta.shortName;
            const emoji =
              instId === 'mySound' && customSample
                ? customSample.emoji
                : meta.emoji;

            return (
              <button
                key={instId}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`fp-btn fp-inst-pill${isSelected ? ' is-active' : ''}`}
                style={
                  isSelected
                    ? { background: meta.accentColorHex, color: '#FFFFFF' }
                    : undefined
                }
                onClick={() => handleSelectInstrument(instId)}
              >
                <span>{emoji}</span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={`fp-btn fp-btn-sm fp-modes-toggle${
            modesDrawerOpen ? ' is-open is-active' : ''
          }`}
          aria-expanded={modesDrawerOpen}
          onClick={() => setModesDrawerOpen((prev) => !prev)}
          title="Open or hide play modes, octave, echo, groove beat, and microphone"
        >
          <span>🎛️ Modes &amp; FX</span>
          {!modesDrawerOpen && activeModeChips.length > 0 && (
            <span className="fp-mode-chips" data-testid="freeplay-active-chips">
              {activeModeChips.slice(0, 3).map((chip) => (
                <span key={chip} className="fp-mode-chip">
                  {chip}
                </span>
              ))}
              {activeModeChips.length > 3 && (
                <span className="fp-mode-chip">
                  +{activeModeChips.length - 3}
                </span>
              )}
            </span>
          )}
          <span className="fp-modes-caret" aria-hidden="true">
            {modesDrawerOpen ? '▴' : '▾'}
          </span>
        </button>
      </div>

      {/* My Sound Quick Actions Bar */}
      {selectedInstrument === 'mySound' && (
        <div className="fp-card fp-mysound-bar">
          <div className="fp-mysound-info">
            {project.customSample ? (
              <>
                <span className="fp-mysound-badge">
                  <span>{project.customSample.emoji}</span>
                  <span>{project.customSample.name}</span>
                  {detectedNoteLabel(project.customSample) && (
                    <span style={{ opacity: 0.72 }}>
                      · {detectedNoteLabel(project.customSample)}
                    </span>
                  )}
                </span>
                <span className="fp-mysound-hint">
                  Play any key to pitch-shift your sound!
                </span>
              </>
            ) : (
              <span className="fp-mysound-hint">
                🎙️ No sound recorded yet! Tap <strong>Record My Sound</strong>{' '}
                and make a funny noise, meow, or roar!
              </span>
            )}
          </div>

          <div className="fp-mysound-actions">
            {engineSnap.isWaitingForMicPermission ? (
              <span className="fp-record-meter is-waiting" role="status">
                🎤 Ask a grown-up to tap Allow!
              </span>
            ) : (
              engineSnap.isSamplingCustomSound && (
                <span className="fp-record-meter">
                  <span>Recording...</span>
                  <span className="fp-record-bar-track">
                    <span
                      className="fp-record-bar-fill"
                      style={{
                        width: `${Math.round(
                          Math.min(
                            1,
                            Math.max(0.08, engineSnap.sampleRecordingProgress)
                          ) * 100
                        )}%`,
                      }}
                    />
                  </span>
                </span>
              )
            )}

            <button
              type="button"
              className={`fp-btn fp-btn-sm fp-looper-rec${
                engineSnap.isSamplingCustomSound
                  ? ' is-recording is-active'
                  : ''
              }${highlightSampleRecordBtn ? ' is-highlighted' : ''}`}
              onClick={() => void handleToggleMySoundRecord()}
            >
              {engineSnap.isWaitingForMicPermission
                ? '🎤 Waiting for Mic...'
                : engineSnap.isSamplingCustomSound
                  ? '⏹ Stop Recording'
                  : '🔴 Record My Sound'}
            </button>

            {project.customSample && (
              <button
                type="button"
                className="fp-btn fp-btn-sm"
                onClick={() => {
                  if (onOpenSampleEditor) {
                    onOpenSampleEditor();
                  } else {
                    showToast('✂️ Open the Studio sampler to trim your custom sound!');
                  }
                }}
              >
                ✂️ Trim Sound
              </button>
            )}

            {savedSampleCount > 0 && (
              <button
                type="button"
                className="fp-btn fp-btn-sm"
                onClick={() => {
                  if (onOpenSavedSamples) {
                    onOpenSavedSamples();
                  } else {
                    showToast('📂 Saved sounds bank opens from the Studio toolbar!');
                  }
                }}
              >
                📂 My Sounds ({savedSampleCount})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Banners (Confirmation Toast / Mic Status) */}
      {toastMessage && (
        <div className="fp-banner fp-banner-toast" role="status">
          <span>{toastMessage}</span>
          <button
            type="button"
            className="fp-banner-close"
            aria-label="Dismiss message"
            onClick={() => setToastMessage(null)}
          >
            ×
          </button>
        </div>
      )}

      {micMessage && (
        <div
          className={`fp-banner ${
            micStatus === 'permissionDenied' || micStatus === 'unavailable'
              ? 'fp-banner-warn'
              : 'fp-banner-mic'
          }`}
          role="status"
        >
          <span>{micMessage}</span>
          <button
            type="button"
            className="fp-banner-close"
            aria-label="Dismiss microphone status"
            onClick={() => setMicMessage(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* 2. Collapsible Modes & FX Drawer */}
      {modesDrawerOpen && (
        <div
          className="fp-card fp-controls-card"
          aria-label="Modes and FX Controls"
        >
          {/* Play Mode */}
          <div className="fp-control-group" role="radiogroup" aria-label="Play Mode">
            {ALL_PLAY_MODES.map((mode) => {
              const meta = FreePlayModeMeta[mode];
              const active = playMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`fp-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => handleSetPlayMode(mode)}
                >
                  <span>{meta.emoji}</span>
                  <span>{meta.displayName}</span>
                </button>
              );
            })}
          </div>

          {/* Key Span */}
          <div className="fp-control-group" role="radiogroup" aria-label="Key Span">
            {(['oneOctave', 'twoOctaves'] as const).map((span) => {
              const meta = FreePlayKeySpanMeta[span];
              const active = keySpan === span;
              return (
                <button
                  key={span}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`fp-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => handleSetKeySpan(span)}
                >
                  {meta.displayName}
                </button>
              );
            })}
          </div>

          {/* Octave Stepper */}
          <div className="fp-control-group" aria-label="Octave Shift">
            <button
              type="button"
              className="fp-btn fp-btn-sm fp-btn-icon"
              disabled={octaveShift <= OCTAVE_SHIFT_MIN}
              onClick={() => handleShiftOctave(-1)}
              aria-label="Octave Down"
            >
              −
            </button>
            <span className="fp-octave-badge" title="Keyboard octave range">
              {octaveDisplay}
            </span>
            <button
              type="button"
              className="fp-btn fp-btn-sm fp-btn-icon"
              disabled={octaveShift >= OCTAVE_SHIFT_MAX}
              onClick={() => handleShiftOctave(1)}
              aria-label="Octave Up"
            >
              +
            </button>
          </div>

          {/* Sustain & Bounce Echo Toggles */}
          <div className="fp-fx-group">
            <button
              type="button"
              aria-pressed={sustainEnabled}
              className={`fp-btn fp-btn-sm fp-toggle-btn${
                sustainEnabled ? ' is-active' : ''
              }`}
              onClick={handleToggleSustain}
            >
              🎵 Sustain {sustainEnabled ? 'ON' : ''}
            </button>

            <button
              type="button"
              aria-pressed={echoEnabled}
              className={`fp-btn fp-btn-sm fp-toggle-echo${
                echoEnabled ? ' is-active' : ''
              }`}
              onClick={handleToggleEcho}
            >
              ✨ Bounce Echo {echoEnabled ? 'ON' : ''}
            </button>
          </div>

          {/* Groove Companion */}
          <div
            className="fp-control-group"
            role="radiogroup"
            aria-label="Groove Companion"
          >
            {ALL_GROOVE_MODES.map((gMode) => {
              const meta = FreePlayGrooveModeMeta[gMode];
              const active = grooveMode === gMode;
              return (
                <button
                  key={gMode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`fp-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => handleSetGrooveMode(gMode)}
                >
                  <span>{meta.emoji}</span>
                  <span>{meta.displayName}</span>
                  {active && gMode !== 'off' && (
                    <span
                      className={`fp-groove-pulse${groovePulseHit ? ' is-hit' : ''}`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Listen to My Piano (Acoustic Mic) */}
          <button
            type="button"
            className={`fp-btn fp-btn-sm fp-mic-pill${
              micStatus === 'listening'
                ? ' is-listening is-active'
                : micStatus === 'permissionDenied' || micStatus === 'unavailable'
                  ? ' is-warning'
                  : ''
            }`}
            onClick={() => void handleToggleMicPitch()}
            title="Optional: play a real or toy piano, or sing near your microphone"
          >
            <span>🎤</span>
            <span>
              {micStatus === 'listening'
                ? micActiveNote !== null
                  ? `Mic · ${noteNameWithOctave(micActiveNote)}`
                  : 'Mic Live'
                : micStatus === 'starting'
                  ? 'Starting...'
                  : 'Listen to My Piano'}
            </span>
          </button>
        </div>
      )}

      {/* 3. Animated Sparkle Stage + Multi-Touch Rainbow Keyboard (Front & Center!) */}
      <FreePlayKeyboard
        vibe={vibe}
        baseMidi={baseMidi}
        keySpan={keySpan}
        playMode={playMode}
        activeNotes={activeNotes}
        loopPlaybackNotes={loopPlaybackNotes}
        sparkles={sparkles}
        liveBadgeText={liveBadgeText}
        liveChordName={liveChordName}
        onNoteOn={handleLiveNoteOn}
        onNoteOff={handleLiveNoteOff}
      />

      {/* 4. 6-Layer Piano-Roll Looper */}
      <FreePlayLooper
        layers={layers}
        liveRecordingNotes={liveRecordingNotes}
        liveRecordingColor={liveRecordingColor}
        isPlaying={isLoopPlaying}
        isRecording={isLoopRecording}
        countInBeat={countInBeat}
        currentBeat={currentBeat}
        bpm={project.bpm}
        activeLayerIds={activeLayerIds}
        canUndo={undoDepth > 0 || layers.length > 0}
        onTogglePlay={handleToggleLooperPlay}
        onToggleRecord={handleToggleLooperRecord}
        onUndoLayer={handleUndoLayer}
        onClearAll={handleClearAllLayers}
        onToggleMuteLayer={handleToggleMuteLayer}
        onDeleteLayer={handleDeleteLayer}
        onSendToStudio={handleSendToBandStudio}
      />
    </div>
  );
}
