import type {
  BandMember,
  BandVibe,
  CalloutId,
  CustomSampleMetadata,
  DrumLane,
  MasterFxSettings,
  ParrotVoiceFX,
  RecordingOutcome,
  SfxPadId,
  SongProject,
  SongSectionId,
  SynthVoice,
} from './types';

export type AudioContextLifecycleState =
  | 'running'
  | 'suspended'
  | 'interrupted'
  | 'closed'
  | 'unavailable';

export type MicPitchStatus =
  | 'off'
  | 'starting'
  | 'listening'
  | 'permissionDenied'
  | 'unavailable';

export interface MicPitchEvent {
  frequencyHz: number;
  midiNote: number;
  centsOffset: number;
  confidence: number;
  rmsLevel: number;
  timestampMs: number;
}

export interface CustomSampleCaptureResult {
  metadata: CustomSampleMetadata;
  trimmedBlob: Blob;
  rawBlob: Blob;
  waveformPeaks: number[];
}

export interface ParrotRecordingOptions {
  /** 'quick' = free-length clip (natural playback speed); 'sync' = 4-bar tempo-synced take. */
  mode: 'quick' | 'sync';
  maxSeconds?: number;
}

export interface ParrotCaptureResult {
  clipId: string;
  filename: string;
  audioBlob: Blob;
  durationSec: number;
  isQuickClip: boolean;
}

export interface BounceWavOptions {
  /** Number of 4-bar loops to render (default: 2). */
  loops?: number;
  /** Output sample rate in Hz (default: 44100). */
  sampleRate?: number;
  /** Optional map of parrot clip filename -> Blob if not already loaded in the engine. */
  parrotAudioBlobs?: Record<string, Blob>;
  /** Optional custom sample audio Blob if not already loaded in the engine. */
  customSampleBlob?: Blob | null;
}

export interface AudioEngineSnapshot {
  isUnlocked: boolean;
  isPlaying: boolean;
  /** Current playback position across the 4-bar loop (0.0 ..< 16.0). */
  currentBeat: number;
  /** Current bar index (0 ..< 4). */
  currentBar: number;
  /** Current 8-step drum grid index (0 ..< 8). */
  currentStep: number;
  /** Optional 1..4 count-in beat while arming a 4-bar recording pass. */
  countInBeat: number | null;
  /** Band member currently being recorded, or null when idle. */
  recordingMember: BandMember | null;
  /** Notes or drum hits captured so far during the active recording pass. */
  recordingNoteCount: number;
  /** True while waiting for the browser microphone permission prompt to resolve. */
  isWaitingForMicPermission: boolean;
  /** True while recording a custom "My Sound" sample from the microphone. */
  isSamplingCustomSound: boolean;
  /** Normalized progress (0..1) of the active custom sample capture. */
  sampleRecordingProgress: number;
  /** Kid-friendly error if the last sample capture failed, or null. */
  customSampleIssue: string | null;
  /** True while recording a Silly Parrot vocal clip. */
  isRecordingParrot: boolean;
  parrotRecordingMode: 'quick' | 'sync' | null;
  /** Kid-friendly error if the last Parrot capture failed, or null. */
  parrotIssue: string | null;
  /** Normalized live microphone RMS level (0..1). */
  micInputLevel: number;
  /** 32 normalized waveform bars (0..1) for live mic / master visualization. */
  activeWaveform: number[];
  bpm: number;
  vibe: BandVibe;
  /** Currently playing song section ('A' or 'B'), alternating automatically in A→B chain mode. */
  activePlaybackSection?: SongSectionId;
}

export const INITIAL_AUDIO_ENGINE_SNAPSHOT: AudioEngineSnapshot = {
  isUnlocked: false,
  isPlaying: false,
  currentBeat: 0,
  currentBar: 0,
  currentStep: 0,
  countInBeat: null,
  recordingMember: null,
  recordingNoteCount: 0,
  isWaitingForMicPermission: false,
  isSamplingCustomSound: false,
  sampleRecordingProgress: 0,
  customSampleIssue: null,
  isRecordingParrot: false,
  parrotRecordingMode: null,
  parrotIssue: null,
  micInputLevel: 0,
  activeWaveform: Array.from({ length: 32 }, () => 0),
  bpm: 110,
  vibe: 'showtime',
  activePlaybackSection: 'A',
};

/**
 * Pure client-side Web Audio API engine contract shared across
 * `web-audio` (implementation), `web-studio-ui`, and `web-play-practice`.
 */
export interface IStudioAudioEngine {
  /** Resumes/creates the AudioContext on first user gesture and preloads bundled assets. */
  unlock(): Promise<void>;
  /** Reports the honest Web Audio context lifecycle state (including Safari `'interrupted'`). */
  getAudioContextState?(): AudioContextLifecycleState;

  // Live instruments
  playDrum(
    lane: DrumLane,
    velocity?: number,
    options?: { recordable?: boolean; bypassMixer?: boolean }
  ): void;
  noteOn(
    member: BandMember,
    midiNote: number,
    velocity?: number,
    voiceOverride?: SynthVoice,
    options?: { bypassMixer?: boolean }
  ): void;
  noteOff(member: BandMember, midiNote: number): void;

  // Project sync & transport
  setProject(project: SongProject): void;
  startTransport(): Promise<void> | void;
  stopTransport(): void;
  setBpm(bpm: number): void;
  setVibe(vibe: BandVibe): void;

  // Bundled SFX & Australian TTS callouts
  triggerSfx(padId: SfxPadId): void;
  triggerCallout(calloutId: CalloutId): void;

  // 4-bar synchronized loop recording
  startFourBarRecording(member: BandMember): Promise<void> | void;
  finishRecordingEarly(): void;
  cancelRecording(): void;

  // Tuned Sound Sampler ("My Sound")
  startCustomSampleRecording(maxSeconds?: number): Promise<void>;
  stopCustomSampleRecording(): Promise<CustomSampleCaptureResult | null>;
  cancelCustomSampleRecording?(): void;
  loadCustomSampleBuffer(
    metadata: CustomSampleMetadata,
    audioData: Blob | ArrayBuffer | AudioBuffer
  ): Promise<void>;
  clearCustomSample(): void;
  previewSampleRange(
    audioData: Blob | ArrayBuffer | AudioBuffer,
    startSec: number,
    endSec: number
  ): Promise<void> | void;
  stopSamplePreview(): void;

  // Silly Parrot vocal sampler (up to 6 clips + pitch/robot/dino FX)
  startParrotRecording(options?: ParrotRecordingOptions): Promise<void>;
  stopParrotRecording(): Promise<ParrotCaptureResult | null>;
  cancelParrotRecording(options?: { resumePlayback?: boolean }): void;
  setParrotClipAudio(
    clipId: string,
    audioData: Blob | ArrayBuffer | AudioBuffer
  ): Promise<void>;
  removeParrotClipAudio(clipId: string): void;
  previewParrotClip(clipId: string, fx?: ParrotVoiceFX): void;
  stopParrotPreview(): void;

  // Offline mixdown to stereo 16-bit WAV (for download / Web Share)
  bounceSongToWav(project: SongProject, options?: BounceWavOptions): Promise<Blob>;

  // Acoustic mic pitch listener for Practice / Free Play
  startMicPitchListener(
    onPitch: (event: MicPitchEvent) => void,
    onStatusChange?: (status: MicPitchStatus, message?: string) => void
  ): Promise<void>;
  stopMicPitchListener(): void;

  // Live Pro Jam mixer, FX & spectrum visualiser hooks (optional for mock compatibility)
  getFrequencyData?(target: Uint8Array<ArrayBuffer>): boolean;
  getTimeDomainData?(target: Uint8Array<ArrayBuffer>): boolean;
  setMasterFx?(fx: Partial<MasterFxSettings>): void;
  setMemberVolume?(member: BandMember, volume: number): void;

  // Telemetry & subscriptions
  getState(): AudioEngineSnapshot;
  subscribe(listener: (snapshot: AudioEngineSnapshot) => void): () => void;
  onBeat(listener: (beat: number, bar: number, step: number) => void): () => void;
  onLevel(listener: (micInputLevel: number, waveform: number[]) => void): () => void;
  onRecordingComplete(
    listener: (member: BandMember, outcome: RecordingOutcome) => void
  ): () => void;

  dispose(): void;
}
