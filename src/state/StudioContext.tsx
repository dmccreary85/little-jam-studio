import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createStudioAudioEngine } from '../audio';
import {
  INITIAL_AUDIO_ENGINE_SNAPSHOT,
  type AudioEngineSnapshot,
  type CustomSampleCaptureResult,
  type IStudioAudioEngine,
  type ParrotCaptureResult,
} from '../core/audioContract';
import {
  ALL_BAND_MEMBERS,
  BandMemberMeta,
  DRUM_STEP_COUNT_16,
  MAX_PARROT_CLIPS,
  SfxPadMeta,
  SurpriseBeatGenerator,
  addNoteToLayer,
  addParrotTake,
  addRecordedLayer,
  adoptStrayNotes,
  clampBpm,
  cloneDrumPattern,
  cloneDrumPattern16,
  collapseDrum16To8,
  createBlankSong,
  createEmptyDrumPattern,
  createEmptyDrumPattern16,
  createLayer,
  createStarterSong,
  deleteLayer,
  deleteNote,
  deleteParrotClip,
  dinoStomp,
  duplicateSectionAToB,
  expandDrum8To16,
  generateId,
  getActiveDrumPattern16,
  getMasterFxSettings,
  getSelectedParrotClip,
  hasRoomForParrotClip,
  hasSectionBContent,
  isMemberAudible,
  isMidiInScale,
  layersForMember,
  notesForMember,
  nudgeLayer,
  quantiseLayer,
  selectParrotClip,
  songHasContentForMember,
  swapLayerVoice,
  switchSongSection,
  syncDrum8CellInto16,
  toggleDrum16Step,
  toggleDrumStep,
  toggleLayerMute,
  updateNoteEvent,
  updateParrotClip,
  wrappedBeat,
  type SfxPadMetaInfo,
} from '../core/models';
import {
  createInitialProducerState,
  dismissProducerMission,
  evaluateProducerMission,
  getNextProducerMissionId,
  handleProducerEvent,
  loadCompletedMissionIds,
  saveCompletedMissionIds,
  startProducerMission,
} from '../core/producerMissions';
import {
  deleteCustomSamplePreset,
  deleteSong,
  listCustomSamplePresets,
  listSongs,
  loadAudioBlob,
  loadDraftProject,
  loadSong,
  renameCustomSamplePreset,
  saveAudioBlob,
  saveCustomSamplePreset,
  saveDraftProject,
  saveSong,
  updateCustomSampleLoop,
} from '../core/storage';
import type {
  AppTab,
  BandMember,
  BandVibe,
  CustomSampleMetadata,
  DrumLane,
  DrumPattern,
  DrumResolution,
  FreePlayLayer,
  MasterFxSettings,
  NoteEvent,
  ParrotClipEntry,
  ParrotDraft,
  ParrotVoiceFX,
  ProducerActionEvent,
  ProducerMissionId,
  ProducerMissionState,
  RecordQuantizeMode,
  RecordingOutcome,
  SavedSampleRecord,
  ScaleId,
  SfxPadId,
  SongProject,
  SongSectionId,
  StarterGroove,
  StudioTier,
  SynthVoice,
  TrackLayer,
} from '../core/types';

// MARK: - Undo, Toast & Onboarding Types

type MemberUndoSnapshot =
  | {
      member: 'dinoDrummer';
      section: SongSectionId;
      drumPattern: DrumPattern;
      drumPattern16?: DrumPattern;
      drumResolution?: DrumResolution;
      swingAmount?: number;
    }
  | {
      member: 'bassBear';
      section: SongSectionId;
      notes: NoteEvent[];
      layers: TrackLayer[];
    }
  | {
      member: 'synthUnicorn';
      section: SongSectionId;
      notes: NoteEvent[];
      layers: TrackLayer[];
    }
  | {
      member: 'sillyParrot';
      parrotClips: ParrotClipEntry[];
      selectedParrotClipID: string | null;
      parrotDraft: ParrotDraft;
    };

type UndoStacks = Record<BandMember, MemberUndoSnapshot[]>;

export interface StatusToast {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ShowToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface StudioOnboardingState {
  didPlay: boolean;
  didSwitch: boolean;
}

const MAX_UNDO_STEPS = 10;
const ONBOARDING_STORAGE_KEY = 'mb_onboard_v1';
const STUDIO_TIER_STORAGE_KEY = 'little_jam_tier_v1';
const DRAFT_AUTOSAVE_DEBOUNCE_MS = 800;

function loadStudioTier(): StudioTier {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'little';
  }
  try {
    return window.localStorage.getItem(STUDIO_TIER_STORAGE_KEY) === 'pro'
      ? 'pro'
      : 'little';
  } catch {
    return 'little';
  }
}

function saveStudioTier(tier: StudioTier): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STUDIO_TIER_STORAGE_KEY, tier);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

const EMPTY_UNDO_STACKS: UndoStacks = {
  dinoDrummer: [],
  bassBear: [],
  synthUnicorn: [],
  sillyParrot: [],
};

function loadOnboardingState(): StudioOnboardingState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { didPlay: false, didSwitch: false };
  }
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return { didPlay: false, didSwitch: false };
    const parsed = JSON.parse(raw) as Partial<StudioOnboardingState>;
    return {
      didPlay: Boolean(parsed.didPlay),
      didSwitch: Boolean(parsed.didSwitch),
    };
  } catch {
    return { didPlay: false, didSwitch: false };
  }
}

function saveOnboardingState(state: StudioOnboardingState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

// Desktop piano keys: A W S E D F T G Y H U J K -> C..C octave
const DESKTOP_PIANO_MAP: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
};

const DESKTOP_DRUM_MAP: Record<string, DrumLane> = {
  Digit1: 'kick',
  Digit2: 'snare',
  Digit3: 'hihat',
  Digit4: 'clap',
  KeyA: 'kick',
  KeyS: 'snare',
  KeyD: 'hihat',
  KeyF: 'clap',
};

export interface StudioModalState {
  songsOpen: boolean;
  saveOpen: boolean;
  trackEditorMember: BandMember | null;
  sampleEditorOpen: boolean;
  sampleEditorInitial: CustomSampleMetadata | null;
  savedSamplesOpen: boolean;
  helpOpen: boolean;
}

export interface StudioContextValue {
  // Navigation & Modal State
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  studioTier: StudioTier;
  setStudioTier: (tier: StudioTier) => void;
  modals: StudioModalState;
  openSongsModal: () => void;
  openSaveModal: () => void;
  openTrackEditor: (member: BandMember) => void;
  openSampleEditor: (sample?: CustomSampleMetadata | null) => void;
  openSavedSamples: () => void;
  openHelpModal: () => void;
  closeAllModals: () => void;

  // First-visit non-blocking nudges
  onboarding: StudioOnboardingState;

  // Core Project & Audio Engine
  project: SongProject;
  setProjectDirect: (next: SongProject) => void;
  selectedMember: BandMember;
  setSelectedMember: (member: BandMember) => void;
  audioEngine: IStudioAudioEngine;
  audioSnapshot: AudioEngineSnapshot;
  micLevel: number;
  liveWaveform: number[];
  activeNotes: Set<number>;
  memberPulses: Record<BandMember, number>;
  lastTriggeredSfx: SfxPadMetaInfo | null;
  statusToast: StatusToast | null;
  showToast: (message: string, options?: ShowToastOptions) => void;
  dismissToast: () => void;

  // Transport & Vibe
  togglePlayback: () => void;
  stopTransport: () => void;
  setBpm: (bpm: number) => void;
  setVibe: (vibe: BandVibe) => void;
  setTitle: (title: string) => void;
  newBlankSong: () => void;
  triggerSfx: (padId: SfxPadId) => void;

  // Live Instruments & Recording
  triggerDrum: (lane: DrumLane, velocity?: number) => void;
  toggleDrumCell: (lane: DrumLane, step: number) => void;
  surpriseBeat: () => void;
  triggerNoteOn: (
    member: BandMember,
    midiNote: number,
    velocity?: number,
    voiceOverride?: SynthVoice
  ) => void;
  triggerNoteOff: (member: BandMember, midiNote: number) => void;
  setSynthVoice: (voice: SynthVoice) => void;
  toggleMuteMember: (member: BandMember) => void;
  toggleSoloMember: (member: BandMember) => void;
  setMemberVolumeAction: (member: BandMember, volume: number) => void;
  setMasterFxAction: (patch: Partial<MasterFxSettings>) => void;
  setDrumResolutionAction: (res: DrumResolution) => void;
  toggleDrum16Cell: (lane: DrumLane, step: number) => void;
  applyProDrumPreset: (pattern16: DrumPattern, name: string, swing?: number) => void;
  setSwingAmountAction: (swing: number) => void;
  toggleMetronomeAction: () => void;
  setRecordQuantizeAction: (mode: RecordQuantizeMode) => void;
  proScale: ScaleId;
  setProScale: (scale: ScaleId) => void;
  proScaleLock: boolean;
  setProScaleLock: (locked: boolean) => void;
  switchSectionAction: (
    target: SongSectionId,
    options?: { copyCurrentIfEmpty?: boolean }
  ) => void;
  duplicateAToBAction: () => void;
  toggleSectionChainAction: () => void;
  updateNoteAction: (
    member: BandMember,
    noteID: string,
    patch: { startBeat?: number; durationBeats?: number; midiNote?: number }
  ) => void;
  clearMemberTrack: (member: BandMember) => void;
  triggerFourBarRecord: (member: BandMember) => void;
  finishRecordingEarly: () => void;
  cancelRecording: () => void;

  // Multi-Layer Editing (Bass & Synth)
  toggleLayerMuteAction: (member: BandMember, layerID: string) => void;
  deleteLayerAction: (member: BandMember, layerID: string) => void;
  swapLayerVoiceAction: (layerID: string, voice: SynthVoice) => void;
  nudgeLayerAction: (member: BandMember, layerID: string, deltaBeats: number) => void;
  quantiseLayerAction: (member: BandMember, layerID: string, gridBeats?: number) => void;
  createLayerAction: (member: BandMember, voice?: SynthVoice) => TrackLayer | null;
  paintNoteAction: (
    member: BandMember,
    preferredLayerID: string | null | undefined,
    midiNote: number,
    startBeat: number,
    durationBeats?: number
  ) => string | null;
  deleteNoteAction: (member: BandMember, noteID: string) => void;

  // Silly Parrot Multi-Clip Voice Booth
  toggleQuickParrotRecording: () => Promise<void>;
  selectParrotClipAction: (clipId: string) => void;
  setParrotStartBeatAction: (beat: number, clipId?: string) => void;
  setParrotRepeatEveryBarAction: (enabled: boolean, clipId?: string) => void;
  setParrotFxAction: (fx: ParrotVoiceFX, clipId?: string) => void;
  toggleParrotClipMuteAction: (clipId: string) => void;
  renameParrotClipAction: (clipId: string, name: string) => void;
  deleteParrotClipAction: (clipId: string) => void;
  previewParrotClipAction: (clipId?: string, fxOverride?: ParrotVoiceFX) => void;

  // Custom Sample ("My Sound")
  customSampleMaxSeconds: number;
  setCustomSampleMaxSeconds: (sec: number) => void;
  samplerEmoji: string;
  setCustomSampleEmoji: (emoji: string) => void;
  toggleCustomSampleLoop: () => void;
  toggleCustomSampleRecording: () => Promise<void>;
  applyTrimmedCustomSample: (params: {
    baseSample: CustomSampleMetadata | null;
    trimmedBlob: Blob;
    rawBlob?: Blob | null;
    durationSec: number;
    trimStartSec: number;
    trimEndSec: number;
    detectedPitchHz: number | null;
    rootMidiNote: number;
    name: string;
    emoji: string;
    loopEnabled: boolean;
    saveToBank: boolean;
  }) => Promise<CustomSampleMetadata>;
  loadSampleBlobForEditing: (
    sample: CustomSampleMetadata
  ) => Promise<{ blob: Blob; isRaw: boolean } | null>;

  // Saved Songs & Saved Samples Bank
  savedSongs: SongProject[];
  savedSamples: SavedSampleRecord[];
  refreshLibraries: () => Promise<void>;
  loadStarterGroove: (groove: StarterGroove) => void;
  loadSavedSongById: (id: string) => Promise<void>;
  saveCurrentSongToLibrary: (titleOverride?: string) => Promise<SongProject>;
  deleteSavedSongById: (id: string) => Promise<void>;
  bounceCurrentSongWav: () => Promise<Blob>;
  selectSavedSamplePreset: (sample: SavedSampleRecord) => Promise<void>;
  renameCurrentSamplePreset: (
    name: string,
    emoji: string
  ) => Promise<CustomSampleMetadata | null>;
  deleteSavedSamplePresetById: (id: string) => Promise<void>;
  previewSavedSamplePreset: (sample: SavedSampleRecord) => Promise<void>;

  // Undo (10-step per member)
  canUndo: (member: BandMember) => boolean;
  undoMember: (member: BandMember) => void;

  // Producer Missions
  producerState: ProducerMissionState;
  startMission: (missionId: ProducerMissionId) => void;
  startNextMission: () => void;
  dismissMission: () => void;

  // Free Play Bridge (persisted across tab switches)
  freePlayLayers: FreePlayLayer[];
  setFreePlayLayers: (layers: FreePlayLayer[]) => void;
  handleSendFromFreePlay: (
    notes: NoteEvent[],
    member: BandMember,
    voice: SynthVoice,
    label: string
  ) => void;
  handleSendFreePlayLayersToStudio: (layers: FreePlayLayer[]) => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function captureMemberSnapshot(
  project: SongProject,
  member: BandMember
): MemberUndoSnapshot {
  const section: SongSectionId = project.activeSection ?? 'A';
  switch (member) {
    case 'dinoDrummer':
      return {
        member: 'dinoDrummer',
        section,
        drumPattern: cloneDrumPattern(project.drumPattern),
        drumPattern16: project.drumPattern16
          ? cloneDrumPattern16(project.drumPattern16)
          : undefined,
        drumResolution: project.drumResolution,
        swingAmount: project.swingAmount,
      };
    case 'bassBear':
      return {
        member: 'bassBear',
        section,
        notes: deepClone(project.bassNotes),
        layers: deepClone(project.bassLayers),
      };
    case 'synthUnicorn':
      return {
        member: 'synthUnicorn',
        section,
        notes: deepClone(project.synthNotes),
        layers: deepClone(project.synthLayers),
      };
    case 'sillyParrot':
      return {
        member: 'sillyParrot',
        parrotClips: deepClone(project.parrotClips),
        selectedParrotClipID: project.selectedParrotClipID,
        parrotDraft: deepClone(project.parrotDraft),
      };
  }
}

function applyMemberSnapshot(
  project: SongProject,
  snap: MemberUndoSnapshot
): SongProject {
  const now = new Date().toISOString();
  switch (snap.member) {
    case 'dinoDrummer':
      return {
        ...project,
        drumPattern: cloneDrumPattern(snap.drumPattern),
        drumPattern16: snap.drumPattern16
          ? cloneDrumPattern16(snap.drumPattern16)
          : expandDrum8To16(snap.drumPattern),
        drumResolution: snap.drumResolution ?? project.drumResolution,
        swingAmount: snap.swingAmount ?? project.swingAmount,
        updatedAt: now,
      };
    case 'bassBear':
      return {
        ...project,
        bassNotes: deepClone(snap.notes),
        bassLayers: deepClone(snap.layers),
        updatedAt: now,
      };
    case 'synthUnicorn':
      return {
        ...project,
        synthNotes: deepClone(snap.notes),
        synthLayers: deepClone(snap.layers),
        updatedAt: now,
      };
    case 'sillyParrot':
      return {
        ...project,
        parrotClips: deepClone(snap.parrotClips),
        selectedParrotClipID: snap.selectedParrotClipID,
        parrotDraft: deepClone(snap.parrotDraft),
        updatedAt: now,
      };
  }
}

export interface StudioProviderProps {
  children: ReactNode;
  audioEngine?: IStudioAudioEngine;
}

export function StudioProvider({
  children,
  audioEngine: providedAudioEngine,
}: StudioProviderProps) {
  const audioEngine = useMemo(
    () => providedAudioEngine ?? createStudioAudioEngine(),
    [providedAudioEngine]
  );

  const [activeTab, setActiveTabState] = useState<AppTab>('studio');
  const [studioTier, setStudioTierState] = useState<StudioTier>(() =>
    loadStudioTier()
  );
  const [proScale, setProScaleState] = useState<ScaleId>('free');
  const [proScaleLock, setProScaleLockState] = useState<boolean>(false);
  const [project, setProjectState] = useState<SongProject>(() => dinoStomp());
  const [selectedMember, setSelectedMemberState] =
    useState<BandMember>('dinoDrummer');
  const [audioSnapshot, setAudioSnapshot] = useState<AudioEngineSnapshot>(() => ({
    ...INITIAL_AUDIO_ENGINE_SNAPSHOT,
    activeWaveform: [...INITIAL_AUDIO_ENGINE_SNAPSHOT.activeWaveform],
  }));
  const [micLevel, setMicLevel] = useState(0);
  const [liveWaveform, setLiveWaveform] = useState<number[]>(() =>
    Array.from({ length: 32 }, () => 0)
  );
  const [activeNotes, setActiveNotes] = useState<Set<number>>(() => new Set());
  const [memberPulses, setMemberPulses] = useState<Record<BandMember, number>>({
    dinoDrummer: 0,
    bassBear: 0,
    synthUnicorn: 0,
    sillyParrot: 0,
  });
  const [lastTriggeredSfx, setLastTriggeredSfx] =
    useState<SfxPadMetaInfo | null>(null);
  const [statusToast, setStatusToast] = useState<StatusToast | null>(null);
  const [onboarding, setOnboarding] = useState<StudioOnboardingState>(() =>
    loadOnboardingState()
  );

  const [undoStacks, setUndoStacks] = useState<UndoStacks>(EMPTY_UNDO_STACKS);
  const [savedSongs, setSavedSongs] = useState<SongProject[]>([]);
  const [savedSamples, setSavedSamples] = useState<SavedSampleRecord[]>([]);
  const [freePlayLayers, setFreePlayLayers] = useState<FreePlayLayer[]>([]);
  const [customSampleMaxSeconds, setCustomSampleMaxSeconds] =
    useState<number>(4);
  const [samplerEmoji, setSamplerEmojiState] = useState<string>('🎤');

  const [producerState, setProducerState] = useState<ProducerMissionState>(() =>
    createInitialProducerState(loadCompletedMissionIds())
  );

  const [modals, setModals] = useState<StudioModalState>({
    songsOpen: false,
    saveOpen: false,
    trackEditorMember: null,
    sampleEditorOpen: false,
    sampleEditorInitial: null,
    savedSamplesOpen: false,
    helpOpen: false,
  });

  // Live refs for async callbacks, StrictMode-safe mutations & event listeners
  const projectRef = useRef(project);
  projectRef.current = project;
  const selectedMemberRef = useRef(selectedMember);
  selectedMemberRef.current = selectedMember;
  const snapshotRef = useRef(audioSnapshot);
  snapshotRef.current = audioSnapshot;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const studioTierRef = useRef(studioTier);
  studioTierRef.current = studioTier;
  const proScaleRef = useRef(proScale);
  proScaleRef.current = proScale;
  const proScaleLockRef = useRef(proScaleLock);
  proScaleLockRef.current = proScaleLock;
  const modalsRef = useRef(modals);
  modalsRef.current = modals;
  const samplerEmojiRef = useRef(samplerEmoji);
  samplerEmojiRef.current = samplerEmoji;
  const undoStacksRef = useRef(undoStacks);
  undoStacksRef.current = undoStacks;
  const producerStateRef = useRef(producerState);
  producerStateRef.current = producerState;
  const savedSongsRef = useRef(savedSongs);
  savedSongsRef.current = savedSongs;
  const onboardingRef = useRef(onboarding);
  onboardingRef.current = onboarding;

  // Local blob cache so trim editor & WAV bounce never miss newly recorded blobs
  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  const committedParrotClipIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const sfxTimerRef = useRef<number | null>(null);
  const draftSaveTimerRef = useRef<number | null>(null);
  const draftHydratedRef = useRef(false);
  const hasMutatedRef = useRef(false);
  const unlockedRef = useRef(false);
  const stoppingSampleRef = useRef(false);

  const applyProject = useCallback((next: SongProject) => {
    hasMutatedRef.current = true;
    projectRef.current = next;
    setProjectState(next);
  }, []);

  const markDidPlay = useCallback(() => {
    if (onboardingRef.current.didPlay) return;
    const next: StudioOnboardingState = {
      ...onboardingRef.current,
      didPlay: true,
    };
    onboardingRef.current = next;
    setOnboarding(next);
    saveOnboardingState(next);
  }, []);

  const markDidSwitch = useCallback(() => {
    if (onboardingRef.current.didSwitch) return;
    const next: StudioOnboardingState = {
      ...onboardingRef.current,
      didSwitch: true,
    };
    onboardingRef.current = next;
    setOnboarding(next);
    saveOnboardingState(next);
  }, []);

  const setSelectedMember = useCallback(
    (member: BandMember) => {
      selectedMemberRef.current = member;
      setSelectedMemberState(member);
      markDidSwitch();
    },
    [markDidSwitch]
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setStatusToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, options?: ShowToastOptions) => {
      const hasAction = Boolean(options?.actionLabel && options?.onAction);
      const durationMs = options?.durationMs ?? (hasAction ? 10_000 : 2800);
      setStatusToast({
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setStatusToast(null);
        toastTimerRef.current = null;
      }, durationMs);
    },
    []
  );

  const pulseMember = useCallback((member: BandMember) => {
    setMemberPulses((prev) => ({
      ...prev,
      [member]: performance.now(),
    }));
  }, []);

  const pushUndo = useCallback((member: BandMember, proj: SongProject) => {
    const snap = captureMemberSnapshot(proj, member);
    const nextStacks: UndoStacks = {
      ...undoStacksRef.current,
      [member]: [
        ...undoStacksRef.current[member].slice(-(MAX_UNDO_STEPS - 1)),
        snap,
      ],
    };
    undoStacksRef.current = nextStacks;
    setUndoStacks(nextStacks);
  }, []);

  const resetUndoStacks = useCallback((nextStacks: UndoStacks) => {
    undoStacksRef.current = nextStacks;
    setUndoStacks(nextStacks);
  }, []);

  const dispatchProducerEvent = useCallback(
    (
      event: ProducerActionEvent,
      overrideCtx?: {
        project?: SongProject;
        selectedMember?: BandMember;
        isPlaying?: boolean;
      }
    ) => {
      const prev = producerStateRef.current;
      if (!prev.activeMissionId || prev.isMissionComplete) return;
      const ctx = {
        project: overrideCtx?.project ?? projectRef.current,
        selectedMember:
          overrideCtx?.selectedMember ?? selectedMemberRef.current,
        isPlaying: overrideCtx?.isPlaying ?? snapshotRef.current.isPlaying,
      };
      const res = handleProducerEvent(prev, event, ctx);
      producerStateRef.current = res.state;
      setProducerState(res.state);
      if (res.justCompletedMission) {
        saveCompletedMissionIds(res.state.completedMissionIds);
        audioEngine.triggerCallout(res.justCompletedMission.completionCallout);
        showToast(`🎉 ${res.justCompletedMission.completionHeadline}`);
      }
    },
    [audioEngine, showToast]
  );

  // Sync project to audio engine
  useEffect(() => {
    audioEngine.setProject(project);
  }, [audioEngine, project]);

  // Re-evaluate Producer Mission whenever project / selectedMember / isPlaying changes
  useEffect(() => {
    const prev = producerStateRef.current;
    if (!prev.activeMissionId || prev.isMissionComplete) return;
    const res = evaluateProducerMission(prev, {
      project,
      selectedMember,
      isPlaying: audioSnapshot.isPlaying,
    });
    if (res.state !== prev) {
      producerStateRef.current = res.state;
      setProducerState(res.state);
    }
    if (res.justCompletedMission) {
      saveCompletedMissionIds(res.state.completedMissionIds);
      audioEngine.triggerCallout(res.justCompletedMission.completionCallout);
      showToast(`🎉 ${res.justCompletedMission.completionHeadline}`);
    }
  }, [audioEngine, audioSnapshot.isPlaying, project, selectedMember, showToast]);

  // Refresh saved libraries on mount
  const refreshLibraries = useCallback(async () => {
    try {
      const [songs, samples] = await Promise.all([
        listSongs(),
        listCustomSamplePresets(),
      ]);
      savedSongsRef.current = songs;
      setSavedSongs(songs);
      setSavedSamples(samples);
    } catch {
      // Ignore storage errors gracefully
    }
  }, []);

  useEffect(() => {
    void refreshLibraries();
  }, [refreshLibraries]);

  // Hydrate all custom sample & parrot blobs for a loaded SongProject; returns names of any missing blobs
  const hydrateProjectBlobs = useCallback(
    async (loaded: SongProject): Promise<string[]> => {
      const missing: string[] = [];
      if (loaded.customSample) {
        const key = loaded.customSample.filename;
        const blob =
          blobCacheRef.current.get(key) ?? (await loadAudioBlob(key));
        if (blob) {
          blobCacheRef.current.set(key, blob);
          await audioEngine.loadCustomSampleBuffer(loaded.customSample, blob);
        } else {
          audioEngine.clearCustomSample();
          missing.push(loaded.customSample.name || 'My Sound');
        }
      } else {
        audioEngine.clearCustomSample();
      }

      for (const clip of loaded.parrotClips) {
        const blob =
          blobCacheRef.current.get(clip.filename) ??
          (await loadAudioBlob(clip.filename));
        if (blob) {
          blobCacheRef.current.set(clip.filename, blob);
          await audioEngine.setParrotClipAudio(clip.id, blob);
        } else {
          audioEngine.removeParrotClipAudio(clip.id);
          missing.push(clip.name || 'Voice clip');
        }
      }
      return missing;
    },
    [audioEngine]
  );

  // Silent working draft restore on mount
  useEffect(() => {
    let cancelled = false;
    void loadDraftProject()
      .then(async (draft) => {
        if (cancelled) return;
        if (draft && !hasMutatedRef.current) {
          const normalized = adoptStrayNotes(draft);
          projectRef.current = normalized;
          setProjectState(normalized);
          const missing = await hydrateProjectBlobs(normalized);
          if (!cancelled && missing.length > 0) {
            showToast(
              `Restored your song — couldn't find saved audio for ${missing.join(', ')}.`
            );
          }
        }
        draftHydratedRef.current = true;
      })
      .catch(() => {
        draftHydratedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateProjectBlobs, showToast]);

  // Debounced silent working draft autosave (~800ms after edits)
  useEffect(() => {
    if (!draftHydratedRef.current && !hasMutatedRef.current) return;
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
    }
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      void saveDraftProject(projectRef.current);
    }, DRAFT_AUTOSAVE_DEBOUNCE_MS);
    return () => {
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
    };
  }, [project]);

  // Flush draft immediately on pagehide or tab hidden (iPad Safari background eviction protection)
  useEffect(() => {
    const flushDraft = () => {
      if (!draftHydratedRef.current && !hasMutatedRef.current) return;
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
      void saveDraftProject(projectRef.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDraft();
      }
    };
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Helper to cancel active mic captures & recording before replacing a song
  const stopAllCaptureAndTransport = useCallback(() => {
    if (snapshotRef.current.recordingMember) {
      audioEngine.cancelRecording();
    }
    if (snapshotRef.current.isSamplingCustomSound) {
      audioEngine.cancelCustomSampleRecording?.();
    }
    if (snapshotRef.current.isRecordingParrot) {
      audioEngine.cancelParrotRecording({ resumePlayback: false });
    }
    audioEngine.stopTransport();
  }, [audioEngine]);

  // Helper to build a 10-second "↩ Bring it back" recovery action for replaced songs
  const createSongReplacementRecovery = useCallback(() => {
    const stashedProject = deepClone(projectRef.current);
    const stashedUndos = deepClone(undoStacksRef.current);
    const stashedMember = selectedMemberRef.current;

    return () => {
      stopAllCaptureAndTransport();
      resetUndoStacks(stashedUndos);
      applyProject(stashedProject);
      selectedMemberRef.current = stashedMember;
      setSelectedMemberState(stashedMember);
      void hydrateProjectBlobs(stashedProject);
      showToast(`↩ Brought back "${stashedProject.title}"!`);
    };
  }, [
    applyProject,
    hydrateProjectBlobs,
    resetUndoStacks,
    showToast,
    stopAllCaptureAndTransport,
  ]);

  // Auto-unmute a member before recording so the child immediately hears what they record
  const unmuteMemberIfMuted = useCallback(
    (member: BandMember) => {
      const current = projectRef.current;
      if (!current.mutedMembers.includes(member)) return;
      const updated: SongProject = {
        ...current,
        mutedMembers: current.mutedMembers.filter((m) => m !== member),
        updatedAt: new Date().toISOString(),
      };
      audioEngine.setProject(updated);
      applyProject(updated);
    },
    [applyProject, audioEngine]
  );

  // Commit a Silly Parrot take idempotently (works whether triggered via onRecordingComplete or stopParrotRecording)
  const commitParrotTake = useCallback(
    async (capture: ParrotCaptureResult) => {
      if (committedParrotClipIdsRef.current.has(capture.clipId)) {
        return;
      }
      committedParrotClipIdsRef.current.add(capture.clipId);

      blobCacheRef.current.set(capture.filename, capture.audioBlob);
      try {
        await saveAudioBlob(capture.filename, capture.audioBlob);
      } catch {
        // Keep in-memory blob cache even if storage fails
      }
      try {
        await audioEngine.setParrotClipAudio(capture.clipId, capture.audioBlob);
      } catch {
        // Best-effort engine buffer load
      }

      const prev = projectRef.current;
      const { project: next, clip } = addParrotTake(prev, {
        id: capture.clipId,
        filename: capture.filename,
        isQuickClip: capture.isQuickClip,
        durationSec: capture.durationSec,
      });
      if (!clip) {
        showToast(
          `Silly Parrot is full (${MAX_PARROT_CLIPS}/${MAX_PARROT_CLIPS})! Delete a clip first.`
        );
        return;
      }
      pushUndo('sillyParrot', prev);
      applyProject(next);
      showToast(`🦜 Saved ${clip.name}!`);
    },
    [applyProject, audioEngine, pushUndo, showToast]
  );

  // Commit a Custom Sample ("My Sound") capture
  const commitCustomSampleCapture = useCallback(
    async (capture: CustomSampleCaptureResult) => {
      const emoji = samplerEmojiRef.current || capture.metadata.emoji || '🎤';
      const meta: CustomSampleMetadata = {
        ...capture.metadata,
        emoji,
        name:
          capture.metadata.name && capture.metadata.name.trim().length > 0
            ? capture.metadata.name
            : 'My Sound',
      };

      blobCacheRef.current.set(meta.filename, capture.trimmedBlob);
      if (meta.rawFilename) {
        blobCacheRef.current.set(meta.rawFilename, capture.rawBlob);
      }

      try {
        await saveAudioBlob(meta.filename, capture.trimmedBlob);
        if (meta.rawFilename) {
          await saveAudioBlob(meta.rawFilename, capture.rawBlob);
        }
        const record: SavedSampleRecord = {
          ...meta,
          blobId: meta.filename,
          rawBlobId: meta.rawFilename ?? null,
          savedAt: new Date().toISOString(),
        };
        await saveCustomSamplePreset(
          record,
          capture.trimmedBlob,
          capture.rawBlob
        );
        await refreshLibraries();
      } catch {
        // Keep working in memory
      }

      try {
        await audioEngine.loadCustomSampleBuffer(meta, capture.trimmedBlob);
      } catch {
        // Ignore decode errors
      }

      const prev = projectRef.current;
      applyProject({
        ...prev,
        synthVoice: 'customSampler',
        customSample: meta,
        updatedAt: new Date().toISOString(),
      });

      setModals((prevModals) =>
        prevModals.sampleEditorOpen
          ? { ...prevModals, sampleEditorInitial: meta }
          : prevModals
      );

      showToast(`${emoji} Sound captured! Play the rainbow keys!`);
    },
    [applyProject, audioEngine, refreshLibraries, showToast]
  );

  // Subscribe to audio engine snapshot, beat, level, and recording complete
  useEffect(() => {
    const unsubState = audioEngine.subscribe((snap) => {
      snapshotRef.current = snap;
      setAudioSnapshot(snap);
      setMicLevel(snap.micInputLevel);
      if (snap.activeWaveform.length > 0) {
        setLiveWaveform(snap.activeWaveform);
      }
    });

    const unsubLevel = audioEngine.onLevel((level, wave) => {
      setMicLevel(level);
      if (wave.length > 0) {
        setLiveWaveform(wave);
      }
    });

    const unsubBeat = audioEngine.onBeat(() => {
      const current = projectRef.current;
      const now = performance.now();
      setMemberPulses((prev) => {
        const next = { ...prev };
        for (const member of ALL_BAND_MEMBERS) {
          if (
            isMemberAudible(current, member) &&
            songHasContentForMember(current, member)
          ) {
            next[member] = now;
          }
        }
        return next;
      });
    });

    const unsubRec = audioEngine.onRecordingComplete(
      (member: BandMember, outcome: RecordingOutcome) => {
        if (outcome.kind === 'drumPattern') {
          if (outcome.recordedNoteCount === 0) {
            showToast("Didn't catch any hits — try tapping the pads!");
            return;
          }
          const prev = projectRef.current;
          pushUndo('dinoDrummer', prev);
          const is16 = outcome.pattern.kick.length === DRUM_STEP_COUNT_16;
          applyProject({
            ...prev,
            drumPattern: is16
              ? collapseDrum16To8(outcome.pattern)
              : cloneDrumPattern(outcome.pattern),
            drumPattern16: is16
              ? cloneDrumPattern16(outcome.pattern)
              : expandDrum8To16(outcome.pattern),
            updatedAt: new Date().toISOString(),
          });
          showToast('🦖 Beat locked in!');
          return;
        }

        if (outcome.kind === 'melodicNotes') {
          if (member !== 'bassBear' && member !== 'synthUnicorn') return;
          const prev = projectRef.current;
          const existing = notesForMember(prev, member);
          const existingIds = new Set(existing.map((n) => n.id));
          const newNotes = outcome.notes.filter((n) => !existingIds.has(n.id));
          if (newNotes.length === 0 || outcome.recordedNoteCount === 0) {
            showToast("Didn't catch any notes — play the keys while recording!");
            return;
          }
          pushUndo(member, prev);
          const merged = [...existing, ...newNotes];
          const next = addRecordedLayer(prev, member, merged);
          applyProject(next);
          showToast(
            `${BandMemberMeta[member].emoji} Added ${newNotes.length} ${newNotes.length === 1 ? 'note' : 'notes'}!`
          );
          return;
        }

        if (outcome.kind === 'parrotAudio') {
          void commitParrotTake({
            clipId: outcome.clipId,
            filename: outcome.filename,
            audioBlob: outcome.audioBlob,
            durationSec: outcome.durationSec,
            isQuickClip: outcome.isQuickClip,
          });
        }
      }
    );

    return () => {
      unsubState();
      unsubLevel();
      unsubBeat();
      unsubRec();
      audioEngine.dispose();
    };
  }, [applyProject, audioEngine, commitParrotTake, pushUndo, showToast]);

  // Hardened iPhone/iPad Safari Web Audio unlock:
  // - Captures gestures on window so nested preventDefault()/stopPropagation() never blocks unlock
  // - Never deadlocks if an early pointerdown/touchstart leaves ctx.resume() pending until touchend/click
  // - Re-arms automatically after lock screen, phone call, Siri, or tab switch (including iOS 'interrupted')
  useEffect(() => {
    const gestureEvents = [
      'touchstart',
      'touchend',
      'pointerdown',
      'pointerup',
      'click',
      'keydown',
    ] as const;
    const activatingEvents = new Set<string>([
      'touchend',
      'pointerup',
      'click',
      'keydown',
    ]);
    let listenersAttached = false;
    let primedInActivatingGesture = false;

    const isRunning = () => {
      if (typeof audioEngine.getAudioContextState === 'function') {
        return audioEngine.getAudioContextState() === 'running';
      }
      return snapshotRef.current.isUnlocked;
    };

    const detachGestureListeners = () => {
      if (!listenersAttached) return;
      listenersAttached = false;
      for (const ev of gestureEvents) {
        window.removeEventListener(ev, tryUnlock, true);
      }
    };

    const attachGestureListeners = () => {
      if (listenersAttached) return;
      listenersAttached = true;
      for (const ev of gestureEvents) {
        window.addEventListener(ev, tryUnlock, { capture: true, passive: true });
      }
    };

    const tryUnlock = (event?: Event) => {
      const isActivating = Boolean(event && activatingEvents.has(event.type));
      if (isRunning() && primedInActivatingGesture) {
        unlockedRef.current = true;
        detachGestureListeners();
        return;
      }

      void audioEngine
        .unlock()
        .then(() => {
          if (isRunning()) {
            unlockedRef.current = true;
            if (isActivating) {
              primedInActivatingGesture = true;
              detachGestureListeners();
            }
          } else {
            unlockedRef.current = false;
          }
        })
        .catch(() => {
          unlockedRef.current = false;
        });
    };

    const rearmIfNeeded = () => {
      if (!isRunning()) {
        unlockedRef.current = false;
        primedInActivatingGesture = false;
        attachGestureListeners();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        primedInActivatingGesture = false;
        attachGestureListeners();
      }
    };

    const onPageShow = () => {
      primedInActivatingGesture = false;
      attachGestureListeners();
    };

    const unsubUnlockWatch = audioEngine.subscribe((snap) => {
      if (!snap.isUnlocked) {
        primedInActivatingGesture = false;
        attachGestureListeners();
      }
    });

    attachGestureListeners();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', rearmIfNeeded);
    return () => {
      detachGestureListeners();
      unsubUnlockWatch();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', rearmIfNeeded);
    };
  }, [audioEngine]);

  // Modal Helpers
  const closeAllModals = useCallback(() => {
    audioEngine.stopSamplePreview();
    audioEngine.stopParrotPreview();
    setModals({
      songsOpen: false,
      saveOpen: false,
      trackEditorMember: null,
      sampleEditorOpen: false,
      sampleEditorInitial: null,
      savedSamplesOpen: false,
      helpOpen: false,
    });
  }, [audioEngine]);

  const openSongsModal = useCallback(() => {
    void refreshLibraries();
    setModals((m) => ({ ...m, songsOpen: true }));
  }, [refreshLibraries]);

  const openSaveModal = useCallback(() => {
    setModals((m) => ({ ...m, saveOpen: true }));
  }, []);

  const openTrackEditor = useCallback((member: BandMember) => {
    const normalized: BandMember =
      member === 'dinoDrummer' ? 'bassBear' : member;
    setModals((m) => ({ ...m, trackEditorMember: normalized }));
  }, []);

  const openSampleEditor = useCallback(
    (sample: CustomSampleMetadata | null = null) => {
      setModals((m) => ({
        ...m,
        sampleEditorOpen: true,
        sampleEditorInitial: sample,
      }));
    },
    []
  );

  const openSavedSamples = useCallback(() => {
    void refreshLibraries();
    setModals((m) => ({ ...m, savedSamplesOpen: true }));
  }, [refreshLibraries]);

  const openHelpModal = useCallback(() => {
    setModals((m) => ({ ...m, helpOpen: true }));
  }, []);

  // Tab switching — cleanly commit active 4-bar recordings, release mic captures, and stop playback
  const setActiveTab = useCallback(
    (nextTab: AppTab) => {
      if (nextTab === activeTabRef.current) return;
      if (nextTab !== 'studio') {
        let stoppedTransport = false;
        if (snapshotRef.current.recordingMember) {
          audioEngine.finishRecordingEarly();
          audioEngine.stopTransport();
          stoppedTransport = true;
        } else if (snapshotRef.current.isRecordingParrot) {
          audioEngine.cancelParrotRecording({ resumePlayback: false });
        }
        if (snapshotRef.current.isSamplingCustomSound) {
          audioEngine.cancelCustomSampleRecording?.();
        }
        if (!stoppedTransport && snapshotRef.current.isPlaying) {
          audioEngine.stopTransport();
        }
      } else if (snapshotRef.current.isSamplingCustomSound) {
        audioEngine.cancelCustomSampleRecording?.();
      }
      activeTabRef.current = nextTab;
      setActiveTabState(nextTab);
    },
    [audioEngine]
  );

  // Transport & Vibe Actions
  const togglePlayback = useCallback(() => {
    void audioEngine.unlock();

    // Big top-bar Stop (or Space) while 4-bar recording ALWAYS keeps played notes AND stops transport
    if (snapshotRef.current.recordingMember) {
      audioEngine.finishRecordingEarly();
      audioEngine.stopTransport();
      return;
    }

    // Hitting Play while quick Parrot recording is active commits the clip cleanly before playing
    if (snapshotRef.current.isRecordingParrot) {
      markDidPlay();
      void (async () => {
        const res = await audioEngine.stopParrotRecording();
        if (res) {
          await commitParrotTake(res);
        }
        if (!snapshotRef.current.isPlaying) {
          await audioEngine.startTransport();
        }
      })();
      return;
    }

    if (snapshotRef.current.isPlaying) {
      audioEngine.stopTransport();
    } else {
      markDidPlay();
      void audioEngine.startTransport();
    }
  }, [audioEngine, commitParrotTake, markDidPlay]);

  const stopTransport = useCallback(() => {
    audioEngine.stopTransport();
  }, [audioEngine]);

  const setBpm = useCallback(
    (nextRaw: number) => {
      const clamped = clampBpm(Math.round(nextRaw));
      const prev = projectRef.current;
      if (clamped === prev.bpm) return;
      audioEngine.setBpm(clamped);
      const updated: SongProject = {
        ...prev,
        bpm: clamped,
        updatedAt: new Date().toISOString(),
      };
      applyProject(updated);
      dispatchProducerEvent(
        { type: 'bpmChanged', from: prev.bpm, to: clamped },
        { project: updated }
      );
    },
    [applyProject, audioEngine, dispatchProducerEvent]
  );

  const setVibe = useCallback(
    (nextVibe: BandVibe) => {
      const prev = projectRef.current;
      if (nextVibe === prev.vibe) return;
      audioEngine.setVibe(nextVibe);
      const updated: SongProject = {
        ...prev,
        vibe: nextVibe,
        updatedAt: new Date().toISOString(),
      };
      applyProject(updated);
      dispatchProducerEvent(
        { type: 'vibeSwitched', from: prev.vibe, to: nextVibe },
        { project: updated }
      );
      showToast(
        nextVibe === 'showtime'
          ? '🎭 Showtime Stage!'
          : '🌿 Cozy Craft Studio!'
      );
    },
    [applyProject, audioEngine, dispatchProducerEvent, showToast]
  );

  const setTitle = useCallback(
    (title: string) => {
      const trimmed = title.trim();
      const prev = projectRef.current;
      applyProject({
        ...prev,
        title: trimmed.length > 0 ? trimmed : 'New Song',
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const newBlankSong = useCallback(() => {
    const restorePrevious = createSongReplacementRecovery();
    stopAllCaptureAndTransport();
    audioEngine.clearCustomSample();
    const blank = createBlankSong(
      projectRef.current.vibe,
      projectRef.current.bpm
    );
    resetUndoStacks(EMPTY_UNDO_STACKS);
    applyProject(blank);
    selectedMemberRef.current = 'dinoDrummer';
    setSelectedMemberState('dinoDrummer');
    showToast('✨ Fresh blank song ready!', {
      actionLabel: '↩ Bring it back',
      onAction: restorePrevious,
    });
  }, [
    applyProject,
    audioEngine,
    createSongReplacementRecovery,
    resetUndoStacks,
    showToast,
    stopAllCaptureAndTransport,
  ]);

  const triggerSfx = useCallback(
    (padId: SfxPadId) => {
      void audioEngine.unlock();
      markDidPlay();
      audioEngine.triggerSfx(padId);
      const meta = SfxPadMeta[padId];
      setLastTriggeredSfx(meta);
      if (sfxTimerRef.current !== null) {
        window.clearTimeout(sfxTimerRef.current);
      }
      sfxTimerRef.current = window.setTimeout(() => {
        setLastTriggeredSfx(null);
        sfxTimerRef.current = null;
      }, 1500);
    },
    [audioEngine, markDidPlay]
  );

  // Live Instruments
  const triggerDrum = useCallback(
    (lane: DrumLane, velocity = 112) => {
      void audioEngine.unlock();
      markDidPlay();
      audioEngine.playDrum(lane, velocity);
      pulseMember('dinoDrummer');
    },
    [audioEngine, markDidPlay, pulseMember]
  );

  const toggleDrumCell = useCallback(
    (lane: DrumLane, step: number) => {
      void audioEngine.unlock();
      markDidPlay();
      const prev = projectRef.current;
      pushUndo('dinoDrummer', prev);
      const nextPattern = toggleDrumStep(prev.drumPattern, lane, step);
      const next16 = syncDrum8CellInto16(
        getActiveDrumPattern16(prev),
        lane,
        step,
        nextPattern[lane][step]
      );
      applyProject({
        ...prev,
        drumPattern: nextPattern,
        drumPattern16: next16,
        updatedAt: new Date().toISOString(),
      });
      if (nextPattern[lane][step]) {
        audioEngine.playDrum(lane, 100, { recordable: false });
        pulseMember('dinoDrummer');
      }
    },
    [applyProject, audioEngine, markDidPlay, pulseMember, pushUndo]
  );

  const surpriseBeat = useCallback(() => {
    void audioEngine.unlock();
    markDidPlay();
    const prev = projectRef.current;
    pushUndo('dinoDrummer', prev);
    const nextPattern = SurpriseBeatGenerator.nextBeat(prev.drumPattern);
    applyProject({
      ...prev,
      drumPattern: nextPattern,
      drumPattern16: expandDrum8To16(nextPattern),
      updatedAt: new Date().toISOString(),
    });
    audioEngine.playDrum('kick', 112, { recordable: false });
    pulseMember('dinoDrummer');
    showToast('🎲 Fresh surprise beat!');
  }, [applyProject, audioEngine, markDidPlay, pulseMember, pushUndo, showToast]);

  const triggerNoteOn = useCallback(
    (
      member: BandMember,
      midiNote: number,
      velocity = 108,
      voiceOverride?: SynthVoice
    ) => {
      void audioEngine.unlock();
      markDidPlay();
      audioEngine.noteOn(member, midiNote, velocity, voiceOverride);
      pulseMember(member);
      setActiveNotes((prev) => {
        if (prev.has(midiNote)) return prev;
        const next = new Set(prev);
        next.add(midiNote);
        return next;
      });
      const current = projectRef.current;
      dispatchProducerEvent({
        type: 'notePlayed',
        member,
        midiNote,
        synthVoice: voiceOverride ?? current.synthVoice,
        hasCustomSample: current.customSample !== null,
      });
    },
    [audioEngine, dispatchProducerEvent, markDidPlay, pulseMember]
  );

  const triggerNoteOff = useCallback(
    (member: BandMember, midiNote: number) => {
      audioEngine.noteOff(member, midiNote);
      setActiveNotes((prev) => {
        if (!prev.has(midiNote)) return prev;
        const next = new Set(prev);
        next.delete(midiNote);
        return next;
      });
    },
    [audioEngine]
  );

  const setSynthVoice = useCallback(
    (voice: SynthVoice) => {
      const prev = projectRef.current;
      applyProject({
        ...prev,
        synthVoice: voice,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const toggleMuteMember = useCallback(
    (member: BandMember) => {
      const prev = projectRef.current;
      const isMutedNow = prev.mutedMembers.includes(member);
      const nextMuted = isMutedNow
        ? prev.mutedMembers.filter((m) => m !== member)
        : [...prev.mutedMembers, member];
      const updated: SongProject = {
        ...prev,
        mutedMembers: nextMuted,
        updatedAt: new Date().toISOString(),
      };
      applyProject(updated);
      dispatchProducerEvent(
        { type: 'muteToggled', member, isNowMuted: !isMutedNow },
        { project: updated }
      );
    },
    [applyProject, dispatchProducerEvent]
  );

  const setStudioTier = useCallback(
    (nextTier: StudioTier) => {
      setStudioTierState(nextTier);
      saveStudioTier(nextTier);
      showToast(
        nextTier === 'pro'
          ? '🎛️ Pro Jam (Ages 7–10) unlocked!'
          : '🧸 Switched to Little Jam (Ages 4–6)'
      );
    },
    [showToast]
  );

  const toggleSoloMember = useCallback(
    (member: BandMember) => {
      const prev = projectRef.current;
      const nextSolo = prev.soloMember === member ? null : member;
      applyProject({
        ...prev,
        soloMember: nextSolo,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const setMemberVolumeAction = useCallback(
    (member: BandMember, volume: number) => {
      const clamped = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1));
      audioEngine.setMemberVolume?.(member, clamped);
      const prev = projectRef.current;
      applyProject({
        ...prev,
        memberVolumes: {
          ...(prev.memberVolumes ?? {}),
          [member]: clamped,
        },
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject, audioEngine]
  );

  const setMasterFxAction = useCallback(
    (patch: Partial<MasterFxSettings>) => {
      const prev = projectRef.current;
      const nextFx: MasterFxSettings = {
        ...getMasterFxSettings(prev),
        ...patch,
      };
      audioEngine.setMasterFx?.(nextFx);
      applyProject({
        ...prev,
        fxSettings: nextFx,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject, audioEngine]
  );

  const setDrumResolutionAction = useCallback(
    (res: DrumResolution) => {
      const prev = projectRef.current;
      const next16 =
        prev.drumPattern16 && prev.drumPattern16.kick.length === DRUM_STEP_COUNT_16
          ? cloneDrumPattern16(prev.drumPattern16)
          : expandDrum8To16(prev.drumPattern);
      applyProject({
        ...prev,
        drumResolution: res,
        drumPattern16: next16,
        drumPattern: res === 8 ? collapseDrum16To8(next16) : prev.drumPattern,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const toggleDrum16Cell = useCallback(
    (lane: DrumLane, step: number) => {
      void audioEngine.unlock();
      markDidPlay();
      const prev = projectRef.current;
      pushUndo('dinoDrummer', prev);
      const current16 = getActiveDrumPattern16(prev);
      const next16 = toggleDrum16Step(current16, lane, step);
      applyProject({
        ...prev,
        drumResolution: 16,
        drumPattern16: next16,
        drumPattern: collapseDrum16To8(next16),
        updatedAt: new Date().toISOString(),
      });
      if (next16[lane][step]) {
        audioEngine.playDrum(lane, step % 2 === 1 ? 88 : 104, {
          recordable: false,
        });
        pulseMember('dinoDrummer');
      }
    },
    [applyProject, audioEngine, markDidPlay, pulseMember, pushUndo]
  );

  const applyProDrumPreset = useCallback(
    (pattern16: DrumPattern, name: string, swing?: number) => {
      void audioEngine.unlock();
      markDidPlay();
      const prev = projectRef.current;
      pushUndo('dinoDrummer', prev);
      const cloned = cloneDrumPattern16(pattern16);
      applyProject({
        ...prev,
        drumResolution: 16,
        drumPattern16: cloned,
        drumPattern: collapseDrum16To8(cloned),
        swingAmount: swing !== undefined ? swing : prev.swingAmount,
        updatedAt: new Date().toISOString(),
      });
      audioEngine.playDrum('kick', 112, { recordable: false });
      pulseMember('dinoDrummer');
      showToast(`🥁 Loaded ${name} 16-step beat!`);
    },
    [applyProject, audioEngine, markDidPlay, pulseMember, pushUndo, showToast]
  );

  const setSwingAmountAction = useCallback(
    (swing: number) => {
      const clamped = Math.min(0.5, Math.max(0, Number.isFinite(swing) ? swing : 0));
      const prev = projectRef.current;
      applyProject({
        ...prev,
        swingAmount: clamped,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const toggleMetronomeAction = useCallback(() => {
    const prev = projectRef.current;
    const next = !prev.metronomeEnabled;
    applyProject({
      ...prev,
      metronomeEnabled: next,
      updatedAt: new Date().toISOString(),
    });
    showToast(next ? '🥁 Metronome click ON' : 'Metronome click OFF');
  }, [applyProject, showToast]);

  const setRecordQuantizeAction = useCallback(
    (mode: RecordQuantizeMode) => {
      const prev = projectRef.current;
      applyProject({
        ...prev,
        recordQuantize: mode,
        updatedAt: new Date().toISOString(),
      });
    },
    [applyProject]
  );

  const setProScale = useCallback((nextScale: ScaleId) => {
    proScaleRef.current = nextScale;
    setProScaleState(nextScale);
    if (nextScale === 'free') {
      proScaleLockRef.current = false;
      setProScaleLockState(false);
    }
  }, []);

  const setProScaleLock = useCallback((locked: boolean) => {
    const effective = proScaleRef.current === 'free' ? false : locked;
    proScaleLockRef.current = effective;
    setProScaleLockState(effective);
  }, []);

  const switchSectionAction = useCallback(
    (target: SongSectionId, options?: { copyCurrentIfEmpty?: boolean }) => {
      if ((projectRef.current.activeSection ?? 'A') === target) return;
      if (snapshotRef.current.recordingMember) {
        audioEngine.finishRecordingEarly();
      }
      const prev = projectRef.current;
      if ((prev.activeSection ?? 'A') === target) return;
      const next = switchSongSection(prev, target, options);
      applyProject(next);
      showToast(
        target === 'B'
          ? '🎼 Editing Section B (Chorus / Part 2)'
          : '🎼 Editing Section A (Verse / Part 1)'
      );
    },
    [applyProject, audioEngine, showToast]
  );

  const duplicateAToBAction = useCallback(() => {
    if (snapshotRef.current.recordingMember) {
      audioEngine.finishRecordingEarly();
    }
    const prev = projectRef.current;
    const next = duplicateSectionAToB(prev);
    applyProject(next);
    showToast('✨ Copied Section A → B and turned on A → B Song Chain!');
  }, [applyProject, audioEngine, showToast]);

  const toggleSectionChainAction = useCallback(() => {
    const prevBefore = projectRef.current;
    const isChaining = prevBefore.sectionPlayback === 'chainAB';
    if (!isChaining && !hasSectionBContent(prevBefore)) {
      if (snapshotRef.current.recordingMember) {
        audioEngine.finishRecordingEarly();
      }
      const next = duplicateSectionAToB(projectRef.current);
      applyProject(next);
      showToast('✨ Created Section B from A — now playing A → B!');
      return;
    }
    const prev = projectRef.current;
    const nextMode = isChaining ? 'loopActive' : 'chainAB';
    applyProject({
      ...prev,
      sectionPlayback: nextMode,
      updatedAt: new Date().toISOString(),
    });
    showToast(
      nextMode === 'chainAB'
        ? '🔁 Song Chain ON: plays Part A → Part B!'
        : `🔁 Looping Part ${prev.activeSection ?? 'A'} only`
    );
  }, [applyProject, audioEngine, showToast]);

  const updateNoteAction = useCallback(
    (
      member: BandMember,
      noteID: string,
      patch: { startBeat?: number; durationBeats?: number; midiNote?: number }
    ) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(updateNoteEvent(prev, member, noteID, patch));
    },
    [applyProject, pushUndo]
  );

  const clearMemberTrack = useCallback(
    (member: BandMember) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      const now = new Date().toISOString();
      let updated: SongProject;
      switch (member) {
        case 'dinoDrummer':
          updated = {
            ...prev,
            drumPattern: createEmptyDrumPattern(),
            drumPattern16: createEmptyDrumPattern16(),
            updatedAt: now,
          };
          break;
        case 'bassBear':
          updated = {
            ...prev,
            bassNotes: [],
            bassLayers: [],
            updatedAt: now,
          };
          break;
        case 'synthUnicorn':
          updated = {
            ...prev,
            synthNotes: [],
            synthLayers: [],
            updatedAt: now,
          };
          break;
        case 'sillyParrot':
          prev.parrotClips.forEach((c) =>
            audioEngine.removeParrotClipAudio(c.id)
          );
          updated = {
            ...prev,
            parrotClips: [],
            selectedParrotClipID: null,
            updatedAt: now,
          };
          break;
      }
      applyProject(updated);
      showToast(`Cleared ${BandMemberMeta[member].displayName}`);
    },
    [applyProject, audioEngine, pushUndo, showToast]
  );

  const triggerFourBarRecord = useCallback(
    (member: BandMember) => {
      void audioEngine.unlock();
      if (snapshotRef.current.recordingMember === member) {
        audioEngine.finishRecordingEarly();
        return;
      }
      if (
        member === 'sillyParrot' &&
        !hasRoomForParrotClip(projectRef.current)
      ) {
        showToast('6/6 voice clips full! Delete a clip first.');
        return;
      }
      if (snapshotRef.current.isRecordingParrot) {
        audioEngine.cancelParrotRecording({ resumePlayback: false });
      }
      if (snapshotRef.current.isSamplingCustomSound) {
        audioEngine.cancelCustomSampleRecording?.();
      }
      markDidPlay();
      unmuteMemberIfMuted(member);
      void audioEngine.startFourBarRecording(member);
    },
    [audioEngine, markDidPlay, showToast, unmuteMemberIfMuted]
  );

  const finishRecordingEarly = useCallback(() => {
    audioEngine.finishRecordingEarly();
  }, [audioEngine]);

  const cancelRecording = useCallback(() => {
    audioEngine.cancelRecording();
  }, [audioEngine]);

  // Layer Editing Actions (computed cleanly outside state updaters for StrictMode safety)
  const toggleLayerMuteAction = useCallback(
    (member: BandMember, layerID: string) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(toggleLayerMute(prev, member, layerID));
    },
    [applyProject, pushUndo]
  );

  const deleteLayerAction = useCallback(
    (member: BandMember, layerID: string) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(deleteLayer(prev, member, layerID));
    },
    [applyProject, pushUndo]
  );

  const swapLayerVoiceAction = useCallback(
    (layerID: string, voice: SynthVoice) => {
      const prev = projectRef.current;
      pushUndo('synthUnicorn', prev);
      applyProject(swapLayerVoice(prev, layerID, voice));
    },
    [applyProject, pushUndo]
  );

  const nudgeLayerAction = useCallback(
    (member: BandMember, layerID: string, deltaBeats: number) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(nudgeLayer(prev, member, layerID, deltaBeats));
    },
    [applyProject, pushUndo]
  );

  const quantiseLayerAction = useCallback(
    (member: BandMember, layerID: string, gridBeats = 0.5) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(quantiseLayer(prev, member, layerID, gridBeats));
      showToast('✨ Notes snapped neatly to the beat!');
    },
    [applyProject, pushUndo, showToast]
  );

  const createLayerAction = useCallback(
    (member: BandMember, voice?: SynthVoice): TrackLayer | null => {
      const prev = projectRef.current;
      const res = createLayer(prev, member, voice);
      if (!res.layer) return null;
      pushUndo(member, prev);
      applyProject(res.project);
      return res.layer;
    },
    [applyProject, pushUndo]
  );

  const paintNoteAction = useCallback(
    (
      member: BandMember,
      preferredLayerID: string | null | undefined,
      midiNote: number,
      startBeat: number,
      durationBeats = 0.5
    ): string | null => {
      const prev = projectRef.current;
      let working = prev;
      let usedLayerID: string | null = preferredLayerID ?? null;
      const layers = layersForMember(working, member);
      if (!usedLayerID || !layers.some((l) => l.id === usedLayerID)) {
        const fallback =
          [...layers].reverse().find((l) => !l.isMuted) ??
          layers[layers.length - 1];
        if (fallback) {
          usedLayerID = fallback.id;
        } else {
          const created = createLayer(working, member);
          working = created.project;
          usedLayerID = created.layer?.id ?? null;
        }
      }
      if (!usedLayerID) return null;
      pushUndo(member, prev);
      const next = addNoteToLayer(working, member, usedLayerID, {
        midiNote,
        startBeat,
        durationBeats,
      });
      applyProject(next);
      return usedLayerID;
    },
    [applyProject, pushUndo]
  );

  const deleteNoteAction = useCallback(
    (member: BandMember, noteID: string) => {
      const prev = projectRef.current;
      pushUndo(member, prev);
      applyProject(deleteNote(prev, member, noteID));
    },
    [applyProject, pushUndo]
  );

  // Silly Parrot Actions
  const toggleQuickParrotRecording = useCallback(async () => {
    await audioEngine.unlock();
    if (snapshotRef.current.isRecordingParrot) {
      const res = await audioEngine.stopParrotRecording();
      if (res) {
        await commitParrotTake(res);
      }
      return;
    }

    if (!hasRoomForParrotClip(projectRef.current)) {
      showToast(
        `6/${MAX_PARROT_CLIPS} voice clips full! Delete a clip to add more.`
      );
      return;
    }

    if (snapshotRef.current.recordingMember) {
      audioEngine.cancelRecording();
    }
    if (snapshotRef.current.isSamplingCustomSound) {
      audioEngine.cancelCustomSampleRecording?.();
    }

    markDidPlay();
    unmuteMemberIfMuted('sillyParrot');

    try {
      await audioEngine.startParrotRecording({ mode: 'quick', maxSeconds: 12 });
    } catch {
      showToast('Mic permission is needed for Silly Parrot!');
    }
  }, [
    audioEngine,
    commitParrotTake,
    markDidPlay,
    showToast,
    unmuteMemberIfMuted,
  ]);

  const selectParrotClipAction = useCallback(
    (clipId: string) => {
      const prev = projectRef.current;
      applyProject(selectParrotClip(prev, clipId));
    },
    [applyProject]
  );

  const setParrotStartBeatAction = useCallback(
    (beat: number, clipId?: string) => {
      const cleanBeat = wrappedBeat(beat);
      const prev = projectRef.current;
      const targetId = clipId ?? prev.selectedParrotClipID;
      if (!targetId || prev.parrotClips.length === 0) {
        applyProject({
          ...prev,
          parrotDraft: { ...prev.parrotDraft, startBeat: cleanBeat },
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      pushUndo('sillyParrot', prev);
      applyProject(updateParrotClip(prev, targetId, { startBeat: cleanBeat }));
    },
    [applyProject, pushUndo]
  );

  const setParrotRepeatEveryBarAction = useCallback(
    (enabled: boolean, clipId?: string) => {
      const prev = projectRef.current;
      const targetId = clipId ?? prev.selectedParrotClipID;
      if (!targetId || prev.parrotClips.length === 0) {
        applyProject({
          ...prev,
          parrotDraft: { ...prev.parrotDraft, repeatEveryBar: enabled },
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      pushUndo('sillyParrot', prev);
      applyProject(
        updateParrotClip(prev, targetId, { repeatEveryBar: enabled })
      );
    },
    [applyProject, pushUndo]
  );

  const setParrotFxAction = useCallback(
    (fx: ParrotVoiceFX, clipId?: string) => {
      const prev = projectRef.current;
      const targetId = clipId ?? prev.selectedParrotClipID;
      let updated: SongProject;
      let previewId: string | null = null;
      if (!targetId || prev.parrotClips.length === 0) {
        updated = {
          ...prev,
          parrotDraft: { ...prev.parrotDraft, fx },
          updatedAt: new Date().toISOString(),
        };
      } else {
        pushUndo('sillyParrot', prev);
        previewId = targetId;
        updated = updateParrotClip(prev, targetId, { fx });
      }
      applyProject(updated);
      dispatchProducerEvent({ type: 'parrotFxChanged', fx }, { project: updated });
      if (previewId) {
        audioEngine.previewParrotClip(previewId, fx);
        pulseMember('sillyParrot');
      }
    },
    [applyProject, audioEngine, dispatchProducerEvent, pulseMember, pushUndo]
  );

  const toggleParrotClipMuteAction = useCallback(
    (clipId: string) => {
      const prev = projectRef.current;
      const found = prev.parrotClips.find((c) => c.id === clipId);
      if (!found) return;
      pushUndo('sillyParrot', prev);
      applyProject(updateParrotClip(prev, clipId, { isMuted: !found.isMuted }));
    },
    [applyProject, pushUndo]
  );

  const renameParrotClipAction = useCallback(
    (clipId: string, name: string) => {
      const cleaned = name.trim();
      if (!cleaned) return;
      const prev = projectRef.current;
      applyProject(updateParrotClip(prev, clipId, { name: cleaned }));
    },
    [applyProject]
  );

  const deleteParrotClipAction = useCallback(
    (clipId: string) => {
      const prev = projectRef.current;
      audioEngine.removeParrotClipAudio(clipId);
      pushUndo('sillyParrot', prev);
      applyProject(deleteParrotClip(prev, clipId));
    },
    [applyProject, audioEngine, pushUndo]
  );

  const previewParrotClipAction = useCallback(
    (clipId?: string, fxOverride?: ParrotVoiceFX) => {
      void audioEngine.unlock();
      const target =
        (clipId
          ? projectRef.current.parrotClips.find((c) => c.id === clipId)
          : getSelectedParrotClip(projectRef.current)) ??
        projectRef.current.parrotClips[0];
      if (!target) {
        showToast('Record a voice clip first to test it!');
        return;
      }
      audioEngine.previewParrotClip(target.id, fxOverride ?? target.fx);
      pulseMember('sillyParrot');
    },
    [audioEngine, pulseMember, showToast]
  );

  // Custom Sample ("My Sound") Actions
  const setCustomSampleEmoji = useCallback(
    (emoji: string) => {
      setSamplerEmojiState(emoji);
      const prev = projectRef.current;
      if (!prev.customSample) return;
      const updatedSample = { ...prev.customSample, emoji };
      applyProject({
        ...prev,
        customSample: updatedSample,
        updatedAt: new Date().toISOString(),
      });
      void renameCustomSamplePreset(
        updatedSample.id,
        updatedSample.name,
        emoji
      ).then(() => refreshLibraries());
    },
    [applyProject, refreshLibraries]
  );

  const toggleCustomSampleLoop = useCallback(() => {
    const prev = projectRef.current;
    if (!prev.customSample) return;
    const loopEnabled = !prev.customSample.loopEnabled;
    const updatedSample = { ...prev.customSample, loopEnabled };
    applyProject({
      ...prev,
      customSample: updatedSample,
      updatedAt: new Date().toISOString(),
    });
    const cachedBlob = blobCacheRef.current.get(updatedSample.filename);
    if (cachedBlob) {
      void audioEngine.loadCustomSampleBuffer(updatedSample, cachedBlob);
    } else {
      void loadAudioBlob(updatedSample.filename).then((blob) => {
        if (blob) {
          blobCacheRef.current.set(updatedSample.filename, blob);
          void audioEngine.loadCustomSampleBuffer(updatedSample, blob);
        }
      });
    }
    void updateCustomSampleLoop(updatedSample.id, loopEnabled).then(() =>
      refreshLibraries()
    );
  }, [applyProject, audioEngine, refreshLibraries]);

  const finishCustomSampleRecording = useCallback(async () => {
    if (stoppingSampleRef.current) return;
    stoppingSampleRef.current = true;
    try {
      const result = await audioEngine.stopCustomSampleRecording();
      if (result) {
        await commitCustomSampleCapture(result);
      }
    } finally {
      stoppingSampleRef.current = false;
    }
  }, [audioEngine, commitCustomSampleCapture]);

  // Auto-finalize custom sample recording the moment the engine hits max duration (progress === 1)
  useEffect(() => {
    if (
      audioSnapshot.isSamplingCustomSound &&
      audioSnapshot.sampleRecordingProgress >= 1
    ) {
      void finishCustomSampleRecording();
    }
  }, [
    audioSnapshot.isSamplingCustomSound,
    audioSnapshot.sampleRecordingProgress,
    finishCustomSampleRecording,
  ]);

  const toggleCustomSampleRecording = useCallback(async () => {
    await audioEngine.unlock();
    if (snapshotRef.current.isSamplingCustomSound) {
      await finishCustomSampleRecording();
      return;
    }
    if (snapshotRef.current.isRecordingParrot) {
      audioEngine.cancelParrotRecording({ resumePlayback: false });
    }
    markDidPlay();
    try {
      await audioEngine.startCustomSampleRecording(customSampleMaxSeconds);
    } catch {
      showToast('Mic permission is needed to record My Sound!');
    }
  }, [
    audioEngine,
    customSampleMaxSeconds,
    finishCustomSampleRecording,
    markDidPlay,
    showToast,
  ]);

  const loadSampleBlobForEditing = useCallback(
    async (
      sample: CustomSampleMetadata
    ): Promise<{ blob: Blob; isRaw: boolean } | null> => {
      if (sample.rawFilename) {
        const cachedRaw = blobCacheRef.current.get(sample.rawFilename);
        if (cachedRaw) return { blob: cachedRaw, isRaw: true };
        const storedRaw = await loadAudioBlob(sample.rawFilename);
        if (storedRaw) {
          blobCacheRef.current.set(sample.rawFilename, storedRaw);
          return { blob: storedRaw, isRaw: true };
        }
      }
      const cached = blobCacheRef.current.get(sample.filename);
      if (cached) return { blob: cached, isRaw: false };
      const stored = await loadAudioBlob(sample.filename);
      if (stored) {
        blobCacheRef.current.set(sample.filename, stored);
        return { blob: stored, isRaw: false };
      }
      return null;
    },
    []
  );

  const applyTrimmedCustomSample = useCallback(
    async (params: {
      baseSample: CustomSampleMetadata | null;
      trimmedBlob: Blob;
      rawBlob?: Blob | null;
      durationSec: number;
      trimStartSec: number;
      trimEndSec: number;
      detectedPitchHz: number | null;
      rootMidiNote: number;
      name: string;
      emoji: string;
      loopEnabled: boolean;
      saveToBank: boolean;
    }): Promise<CustomSampleMetadata> => {
      const id = params.baseSample?.id ?? generateId();
      const filename = `sample-${id}-${Date.now()}.wav`;
      const rawFilename =
        params.baseSample?.rawFilename ??
        (params.rawBlob ? `sample-raw-${id}.wav` : null);

      const meta: CustomSampleMetadata = {
        id,
        name: params.name.trim() || 'My Sound',
        emoji: params.emoji.trim() || '🎤',
        filename,
        rawFilename,
        rootMidiNote: params.rootMidiNote,
        detectedPitchHz: params.detectedPitchHz,
        loopEnabled: params.loopEnabled,
        durationSec: params.durationSec,
        trimStartSec: params.trimStartSec,
        trimEndSec: params.trimEndSec,
      };

      blobCacheRef.current.set(filename, params.trimmedBlob);
      await saveAudioBlob(filename, params.trimmedBlob);
      if (params.rawBlob && rawFilename) {
        blobCacheRef.current.set(rawFilename, params.rawBlob);
        await saveAudioBlob(rawFilename, params.rawBlob);
      }

      if (params.saveToBank) {
        const record: SavedSampleRecord = {
          ...meta,
          blobId: filename,
          rawBlobId: rawFilename,
          savedAt: new Date().toISOString(),
        };
        await saveCustomSamplePreset(
          record,
          params.trimmedBlob,
          params.rawBlob ?? undefined
        );
        await refreshLibraries();
      }

      await audioEngine.loadCustomSampleBuffer(meta, params.trimmedBlob);
      setSamplerEmojiState(meta.emoji);
      const prev = projectRef.current;
      applyProject({
        ...prev,
        synthVoice: 'customSampler',
        customSample: meta,
        updatedAt: new Date().toISOString(),
      });
      showToast(
        params.saveToBank
          ? `💾 Saved "${meta.name}" to My Sounds!`
          : `✂️ Applied "${meta.name}" to Synth!`
      );
      return meta;
    },
    [applyProject, audioEngine, refreshLibraries, showToast]
  );

  // Songs Library & Save/Export
  const loadStarterGroove = useCallback(
    (groove: StarterGroove) => {
      const restorePrevious = createSongReplacementRecovery();
      stopAllCaptureAndTransport();
      audioEngine.clearCustomSample();
      const starter = createStarterSong(groove);
      resetUndoStacks(EMPTY_UNDO_STACKS);
      applyProject(starter);
      dispatchProducerEvent(
        { type: 'starterLoaded', groove },
        { project: starter }
      );
      showToast(`🎵 Loaded ${starter.title}!`, {
        actionLabel: '↩ Bring it back',
        onAction: restorePrevious,
      });
    },
    [
      applyProject,
      audioEngine,
      createSongReplacementRecovery,
      dispatchProducerEvent,
      resetUndoStacks,
      showToast,
      stopAllCaptureAndTransport,
    ]
  );

  const loadSavedSongById = useCallback(
    async (id: string) => {
      const loaded = await loadSong(id);
      if (!loaded) {
        showToast('Could not find that saved song.');
        return;
      }
      const restorePrevious = createSongReplacementRecovery();
      stopAllCaptureAndTransport();
      const normalized = adoptStrayNotes(loaded);
      const missing = await hydrateProjectBlobs(normalized);
      resetUndoStacks(EMPTY_UNDO_STACKS);
      applyProject(normalized);
      if (missing.length > 0) {
        showToast(
          `Loaded "${normalized.title}" — couldn't find audio for ${missing.join(', ')}.`,
          {
            actionLabel: '↩ Bring it back',
            onAction: restorePrevious,
          }
        );
      } else {
        showToast(`🎵 Loaded "${normalized.title}"!`, {
          actionLabel: '↩ Bring it back',
          onAction: restorePrevious,
        });
      }
    },
    [
      applyProject,
      createSongReplacementRecovery,
      hydrateProjectBlobs,
      resetUndoStacks,
      showToast,
      stopAllCaptureAndTransport,
    ]
  );

  const saveCurrentSongToLibrary = useCallback(
    async (titleOverride?: string): Promise<SongProject> => {
      const current = projectRef.current;
      const toSave: SongProject = {
        ...current,
        title:
          titleOverride && titleOverride.trim().length > 0
            ? titleOverride.trim()
            : current.title,
      };

      // Ensure any cached blobs for parrot clips & custom sample are persisted to IndexedDB
      if (toSave.customSample) {
        const blob = blobCacheRef.current.get(toSave.customSample.filename);
        if (blob) {
          await saveAudioBlob(toSave.customSample.filename, blob);
        }
        if (toSave.customSample.rawFilename) {
          const raw = blobCacheRef.current.get(toSave.customSample.rawFilename);
          if (raw) {
            await saveAudioBlob(toSave.customSample.rawFilename, raw);
          }
        }
      }
      for (const clip of toSave.parrotClips) {
        const blob = blobCacheRef.current.get(clip.filename);
        if (blob) {
          await saveAudioBlob(clip.filename, blob);
        }
      }

      const saved = await saveSong(toSave);
      applyProject(saved);
      await refreshLibraries();
      dispatchProducerEvent({ type: 'songSaved' }, { project: saved });
      showToast(`💾 Saved "${saved.title}"!`);
      return saved;
    },
    [applyProject, dispatchProducerEvent, refreshLibraries, showToast]
  );

  const deleteSavedSongById = useCallback(
    async (id: string) => {
      const existing =
        savedSongsRef.current.find((s) => s.id === id) ?? (await loadSong(id));
      await deleteSong(id);
      await refreshLibraries();
      if (existing) {
        const snapshot = deepClone(existing);
        showToast(`Removed '${snapshot.title}'`, {
          actionLabel: '↩ Bring it back',
          onAction: () => {
            void (async () => {
              await saveSong(snapshot);
              await refreshLibraries();
              showToast(`↩ Brought back "${snapshot.title}"!`);
            })();
          },
        });
      } else {
        showToast('Removed song from saved library');
      }
    },
    [refreshLibraries, showToast]
  );

  const bounceCurrentSongWav = useCallback(async (): Promise<Blob> => {
    const current = projectRef.current;
    const parrotAudioBlobs: Record<string, Blob> = {};
    for (const clip of current.parrotClips) {
      const blob =
        blobCacheRef.current.get(clip.filename) ??
        (await loadAudioBlob(clip.filename));
      if (blob) {
        parrotAudioBlobs[clip.filename] = blob;
      }
    }

    let customSampleBlob: Blob | null = null;
    if (current.customSample) {
      customSampleBlob =
        blobCacheRef.current.get(current.customSample.filename) ??
        (await loadAudioBlob(current.customSample.filename));
    }

    return audioEngine.bounceSongToWav(current, {
      loops: 2,
      sampleRate: 44100,
      parrotAudioBlobs,
      customSampleBlob,
    });
  }, [audioEngine]);

  // Saved Samples Bank Actions
  const selectSavedSamplePreset = useCallback(
    async (sample: SavedSampleRecord) => {
      const key = sample.blobId || sample.filename;
      const blob = blobCacheRef.current.get(key) ?? (await loadAudioBlob(key));
      if (!blob) {
        showToast(`Couldn't find audio for "${sample.name}".`);
        return;
      }
      blobCacheRef.current.set(sample.filename, blob);
      await audioEngine.loadCustomSampleBuffer(sample, blob);
      setSamplerEmojiState(sample.emoji);
      const prev = projectRef.current;
      applyProject({
        ...prev,
        synthVoice: 'customSampler',
        customSample: {
          id: sample.id,
          name: sample.name,
          emoji: sample.emoji,
          filename: sample.filename,
          rawFilename: sample.rawFilename ?? sample.rawBlobId ?? null,
          rootMidiNote: sample.rootMidiNote,
          detectedPitchHz: sample.detectedPitchHz ?? null,
          loopEnabled: sample.loopEnabled,
          durationSec: sample.durationSec,
          trimStartSec: sample.trimStartSec ?? null,
          trimEndSec: sample.trimEndSec ?? null,
        },
        updatedAt: new Date().toISOString(),
      });
      showToast(`${sample.emoji} Loaded "${sample.name}"!`);
    },
    [applyProject, audioEngine, showToast]
  );

  const renameCurrentSamplePreset = useCallback(
    async (
      name: string,
      emoji: string
    ): Promise<CustomSampleMetadata | null> => {
      const current = projectRef.current.customSample;
      if (!current) return null;
      const cleanName = name.trim() || 'My Sound';
      const cleanEmoji = emoji.trim() || '🎤';
      const updatedMeta: CustomSampleMetadata = {
        ...current,
        name: cleanName,
        emoji: cleanEmoji,
      };
      setSamplerEmojiState(cleanEmoji);
      applyProject({
        ...projectRef.current,
        customSample: updatedMeta,
        updatedAt: new Date().toISOString(),
      });
      const existing = await renameCustomSamplePreset(
        current.id,
        cleanName,
        cleanEmoji
      );
      if (!existing) {
        const blob =
          blobCacheRef.current.get(current.filename) ??
          (await loadAudioBlob(current.filename));
        const rawBlob = current.rawFilename
          ? (blobCacheRef.current.get(current.rawFilename) ??
            (await loadAudioBlob(current.rawFilename)))
          : null;
        await saveCustomSamplePreset(
          {
            ...updatedMeta,
            blobId: updatedMeta.filename,
            rawBlobId: updatedMeta.rawFilename ?? null,
            savedAt: new Date().toISOString(),
          },
          blob ?? undefined,
          rawBlob ?? undefined
        );
      }
      await refreshLibraries();
      showToast(`💾 Saved "${cleanName}"!`);
      return updatedMeta;
    },
    [applyProject, refreshLibraries, showToast]
  );

  const deleteSavedSamplePresetById = useCallback(
    async (id: string) => {
      const protectedFilenames = [
        projectRef.current.customSample?.filename,
        projectRef.current.customSample?.rawFilename,
      ].filter((name): name is string => Boolean(name));
      await deleteCustomSamplePreset(id, protectedFilenames);
      await refreshLibraries();
      showToast('Deleted sound from My Sounds');
    },
    [refreshLibraries, showToast]
  );

  const previewSavedSamplePreset = useCallback(
    async (sample: SavedSampleRecord) => {
      await audioEngine.unlock();
      const key = sample.blobId || sample.filename;
      const blob = blobCacheRef.current.get(key) ?? (await loadAudioBlob(key));
      if (blob) {
        await audioEngine.previewSampleRange(
          blob,
          0,
          Math.max(0.15, sample.durationSec || 2)
        );
      } else {
        showToast(`Couldn't find audio for "${sample.name}".`);
      }
    },
    [audioEngine, showToast]
  );

  // Undo Actions (section-scoped for Drums/Bass/Synth so Section A undo never clobbers Section B)
  const canUndo = useCallback(
    (member: BandMember) => {
      if (audioSnapshot.recordingMember === member) return true;
      if (member === 'sillyParrot' && audioSnapshot.isRecordingParrot) {
        return true;
      }
      const stack = undoStacks[member];
      if (member === 'sillyParrot') {
        return stack.length > 0;
      }
      const activeSection: SongSectionId = project.activeSection ?? 'A';
      return stack.some(
        (snap) => snap.member !== 'sillyParrot' && snap.section === activeSection
      );
    },
    [
      audioSnapshot.isRecordingParrot,
      audioSnapshot.recordingMember,
      project.activeSection,
      undoStacks,
    ]
  );

  const undoMember = useCallback(
    (member: BandMember) => {
      if (snapshotRef.current.recordingMember === member) {
        audioEngine.cancelRecording();
        showToast('Cancelled take');
        return;
      }
      if (member === 'sillyParrot' && snapshotRef.current.isRecordingParrot) {
        audioEngine.cancelParrotRecording({ resumePlayback: false });
        showToast('Cancelled recording');
        return;
      }

      const prevStacks = undoStacksRef.current;
      const stack = prevStacks[member];
      if (stack.length === 0) return;

      const activeSection: SongSectionId =
        projectRef.current.activeSection ?? 'A';
      let matchIdx = -1;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const candidate = stack[i];
        if (
          candidate.member === 'sillyParrot' ||
          candidate.section === activeSection
        ) {
          matchIdx = i;
          break;
        }
      }
      if (matchIdx < 0) return;

      const snap = stack[matchIdx];
      const nextMemberStack = [
        ...stack.slice(0, matchIdx),
        ...stack.slice(matchIdx + 1),
      ];
      const nextStacks: UndoStacks = {
        ...prevStacks,
        [member]: nextMemberStack,
      };
      resetUndoStacks(nextStacks);

      const restored = applyMemberSnapshot(projectRef.current, snap);
      applyProject(restored);

      if (snap.member === 'sillyParrot') {
        for (const clip of snap.parrotClips) {
          const cached = blobCacheRef.current.get(clip.filename);
          if (cached) {
            void audioEngine.setParrotClipAudio(clip.id, cached);
          } else {
            void loadAudioBlob(clip.filename).then((blob) => {
              if (blob) {
                blobCacheRef.current.set(clip.filename, blob);
                void audioEngine.setParrotClipAudio(clip.id, blob);
              }
            });
          }
        }
      }
      showToast(`↩ Undid ${BandMemberMeta[member].shortName}`);
    },
    [applyProject, audioEngine, resetUndoStacks, showToast]
  );

  // Producer Mission Actions
  const startMission = useCallback(
    (missionId: ProducerMissionId) => {
      const current = projectRef.current;
      const result = startProducerMission(producerStateRef.current, missionId, {
        project: current,
        selectedMember: selectedMemberRef.current,
        isPlaying: snapshotRef.current.isPlaying,
      });

      if (result.shouldResetToBlank) {
        const restorePrevious = createSongReplacementRecovery();
        stopAllCaptureAndTransport();
        audioEngine.clearCustomSample();
        const blank = createBlankSong(current.vibe, current.bpm);
        resetUndoStacks(EMPTY_UNDO_STACKS);
        applyProject(blank);
        showToast('✨ Started fresh for your mission!', {
          actionLabel: '↩ Bring it back',
          onAction: restorePrevious,
        });
      }

      selectedMemberRef.current = result.recommendedMember;
      setSelectedMemberState(result.recommendedMember);
      producerStateRef.current = result.state;
      setProducerState(result.state);
      activeTabRef.current = 'studio';
      setActiveTabState('studio');
      if (result.justCompletedMission) {
        saveCompletedMissionIds(result.state.completedMissionIds);
        audioEngine.triggerCallout(
          result.justCompletedMission.completionCallout
        );
      }
    },
    [
      applyProject,
      audioEngine,
      createSongReplacementRecovery,
      resetUndoStacks,
      showToast,
      stopAllCaptureAndTransport,
    ]
  );

  const startNextMission = useCallback(() => {
    const activeId = producerStateRef.current.activeMissionId;
    if (!activeId) return;
    const nextId = getNextProducerMissionId(activeId);
    if (nextId) {
      startMission(nextId);
    } else {
      const next = dismissProducerMission(producerStateRef.current);
      producerStateRef.current = next;
      setProducerState(next);
    }
  }, [startMission]);

  const dismissMission = useCallback(() => {
    const next = dismissProducerMission(producerStateRef.current);
    producerStateRef.current = next;
    setProducerState(next);
  }, []);

  // Free Play -> Band Studio handoff (legacy single-bundle fallback)
  const handleSendFromFreePlay = useCallback(
    (
      notes: NoteEvent[],
      member: BandMember,
      voice: SynthVoice,
      label: string
    ) => {
      const targetMember: BandMember =
        member === 'bassBear' ? 'bassBear' : 'synthUnicorn';
      if (notes.length > 0) {
        const prev = projectRef.current;
        pushUndo(targetMember, prev);
        const layerId = generateId();
        const stampedNotes = notes.map((n) => ({
          ...n,
          id: generateId(),
          instrumentVoice: voice,
          layerID: layerId,
        }));
        const existing = notesForMember(prev, targetMember);
        let next = addRecordedLayer(prev, targetMember, [
          ...existing,
          ...stampedNotes,
        ]);
        if (label.trim().length > 0) {
          if (targetMember === 'bassBear') {
            next = {
              ...next,
              bassLayers: next.bassLayers.map((l) =>
                l.id === layerId ? { ...l, name: label.trim() } : l
              ),
            };
          } else {
            next = {
              ...next,
              synthLayers: next.synthLayers.map((l) =>
                l.id === layerId ? { ...l, name: label.trim() } : l
              ),
            };
          }
        }
        applyProject(next);
      }
      selectedMemberRef.current = targetMember;
      setSelectedMemberState(targetMember);
      activeTabRef.current = 'studio';
      setActiveTabState('studio');
      showToast(`🎸 Added ${label || 'Free Play loop'} to Band Studio!`);
    },
    [applyProject, pushUndo, showToast]
  );

  // Free Play -> Band Studio multi-layer handoff preserving each layer's exact member & voice
  const handleSendFreePlayLayersToStudio = useCallback(
    (layers: FreePlayLayer[]) => {
      const nonEmpty = layers.filter((l) => l.notes.length > 0);
      if (nonEmpty.length === 0) {
        showToast('Record a loop layer first!');
        return;
      }

      const audible = nonEmpty.filter((l) => !l.isMuted);
      if (audible.length === 0) {
        showToast('Unmute at least one layer first!');
        return;
      }

      const prev = projectRef.current;
      const touchedMembers = new Set<'bassBear' | 'synthUnicorn'>();
      for (const layer of audible) {
        touchedMembers.add(
          layer.member === 'bassBear' ? 'bassBear' : 'synthUnicorn'
        );
      }
      for (const member of touchedMembers) {
        pushUndo(member, prev);
      }

      let next = prev;
      let lastTargetMember: BandMember = 'synthUnicorn';

      for (const fpLayer of audible) {
        const targetMember: 'bassBear' | 'synthUnicorn' =
          fpLayer.member === 'bassBear' ? 'bassBear' : 'synthUnicorn';
        lastTargetMember = targetMember;
        const voice: SynthVoice =
          targetMember === 'bassBear' ? 'funkyPiano' : fpLayer.voice;
        const layerId = generateId();
        const stampedNotes = fpLayer.notes.map((n) => ({
          ...n,
          id: generateId(),
          instrumentVoice: voice,
          layerID: layerId,
        }));
        const existing = notesForMember(next, targetMember);
        next = addRecordedLayer(next, targetMember, [
          ...existing,
          ...stampedNotes,
        ]);
        const label = fpLayer.name.trim();
        if (targetMember === 'bassBear') {
          next = {
            ...next,
            bassLayers: next.bassLayers.map((l) =>
              l.id === layerId
                ? { ...l, name: label || l.name, voice }
                : l
            ),
          };
        } else {
          next = {
            ...next,
            synthLayers: next.synthLayers.map((l) =>
              l.id === layerId
                ? { ...l, name: label || l.name, voice }
                : l
            ),
          };
        }
      }

      applyProject(next);
      selectedMemberRef.current = lastTargetMember;
      setSelectedMemberState(lastTargetMember);
      activeTabRef.current = 'studio';
      setActiveTabState('studio');
      const count = audible.length;
      showToast(
        `🎸 Sent ${count} ${count === 1 ? 'layer' : 'layers'} to Band Studio!`
      );
    },
    [applyProject, pushUndo, showToast]
  );

  // Global keyboard shortcuts (Escape closes any open modal; Studio Space/1-4/A-K play cleanly without hijacking focused controls)
  useEffect(() => {
    const heldKeyToNote = new Map<string, { member: BandMember; midi: number }>();

    const isAnyModalOpen = () => {
      const m = modalsRef.current;
      return (
        m.songsOpen ||
        m.saveOpen ||
        m.trackEditorMember !== null ||
        m.sampleEditorOpen ||
        m.savedSamplesOpen ||
        m.helpOpen
      );
    };

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const isInteractiveSpaceTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (isEditableTarget(target)) return true;
      return Boolean(
        target.closest(
          'button, a[href], input, textarea, select, [role="button"]'
        )
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAnyModalOpen()) {
          e.preventDefault();
          closeAllModals();
        }
        return;
      }

      if (activeTabRef.current !== 'studio') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target) || isAnyModalOpen()) return;

      if (e.code === 'Space') {
        if (isInteractiveSpaceTarget(e.target)) {
          return;
        }
        e.preventDefault();
        if (!e.repeat) {
          togglePlayback();
        }
        return;
      }

      if (e.repeat) return;

      const member = selectedMemberRef.current;
      if (member === 'dinoDrummer') {
        const lane = DESKTOP_DRUM_MAP[e.code];
        if (lane) {
          e.preventDefault();
          triggerDrum(lane, 112);
        }
        return;
      }

      if (member === 'bassBear' || member === 'synthUnicorn') {
        const semitone = DESKTOP_PIANO_MAP[e.code];
        if (semitone !== undefined && !heldKeyToNote.has(e.code)) {
          e.preventDefault();
          if (
            member === 'synthUnicorn' &&
            projectRef.current.synthVoice === 'customSampler' &&
            !projectRef.current.customSample
          ) {
            showToast(
              "🎙️ Tap 'Record My Sound' above first, then play the keys!"
            );
            return;
          }
          const base = member === 'bassBear' ? 36 : 60;
          const midi = base + semitone;
          if (
            studioTierRef.current === 'pro' &&
            proScaleRef.current !== 'free' &&
            proScaleLockRef.current &&
            !isMidiInScale(proScaleRef.current, midi)
          ) {
            return;
          }
          heldKeyToNote.set(e.code, { member, midi });
          triggerNoteOn(member, midi, member === 'bassBear' ? 112 : 108);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const active = heldKeyToNote.get(e.code);
      if (active) {
        heldKeyToNote.delete(e.code);
        triggerNoteOff(active.member, active.midi);
      }
    };

    const releaseAll = () => {
      for (const [, active] of heldKeyToNote) {
        triggerNoteOff(active.member, active.midi);
      }
      heldKeyToNote.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }, [
    closeAllModals,
    showToast,
    togglePlayback,
    triggerDrum,
    triggerNoteOff,
    triggerNoteOn,
  ]);

  const value: StudioContextValue = {
    activeTab,
    setActiveTab,
    studioTier,
    setStudioTier,
    modals,
    openSongsModal,
    openSaveModal,
    openTrackEditor,
    openSampleEditor,
    openSavedSamples,
    openHelpModal,
    closeAllModals,
    onboarding,
    project,
    setProjectDirect: applyProject,
    selectedMember,
    setSelectedMember,
    audioEngine,
    audioSnapshot,
    micLevel,
    liveWaveform,
    activeNotes,
    memberPulses,
    lastTriggeredSfx,
    statusToast,
    showToast,
    dismissToast,
    togglePlayback,
    stopTransport,
    setBpm,
    setVibe,
    setTitle,
    newBlankSong,
    triggerSfx,
    triggerDrum,
    toggleDrumCell,
    surpriseBeat,
    triggerNoteOn,
    triggerNoteOff,
    setSynthVoice,
    toggleMuteMember,
    toggleSoloMember,
    setMemberVolumeAction,
    setMasterFxAction,
    setDrumResolutionAction,
    toggleDrum16Cell,
    applyProDrumPreset,
    setSwingAmountAction,
    toggleMetronomeAction,
    setRecordQuantizeAction,
    proScale,
    setProScale,
    proScaleLock,
    setProScaleLock,
    switchSectionAction,
    duplicateAToBAction,
    toggleSectionChainAction,
    updateNoteAction,
    clearMemberTrack,
    triggerFourBarRecord,
    finishRecordingEarly,
    cancelRecording,
    toggleLayerMuteAction,
    deleteLayerAction,
    swapLayerVoiceAction,
    nudgeLayerAction,
    quantiseLayerAction,
    createLayerAction,
    paintNoteAction,
    deleteNoteAction,
    toggleQuickParrotRecording,
    selectParrotClipAction,
    setParrotStartBeatAction,
    setParrotRepeatEveryBarAction,
    setParrotFxAction,
    toggleParrotClipMuteAction,
    renameParrotClipAction,
    deleteParrotClipAction,
    previewParrotClipAction,
    customSampleMaxSeconds,
    setCustomSampleMaxSeconds,
    samplerEmoji,
    setCustomSampleEmoji,
    toggleCustomSampleLoop,
    toggleCustomSampleRecording,
    applyTrimmedCustomSample,
    loadSampleBlobForEditing,
    savedSongs,
    savedSamples,
    refreshLibraries,
    loadStarterGroove,
    loadSavedSongById,
    saveCurrentSongToLibrary,
    deleteSavedSongById,
    bounceCurrentSongWav,
    selectSavedSamplePreset,
    renameCurrentSamplePreset,
    deleteSavedSamplePresetById,
    previewSavedSamplePreset,
    canUndo,
    undoMember,
    producerState,
    startMission,
    startNextMission,
    dismissMission,
    freePlayLayers,
    setFreePlayLayers,
    handleSendFromFreePlay,
    handleSendFreePlayLayersToStudio,
  };

  return (
    <StudioContext.Provider value={value}>{children}</StudioContext.Provider>
  );
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error('useStudio must be used within a StudioProvider');
  }
  return ctx;
}
