import {
  INITIAL_AUDIO_ENGINE_SNAPSHOT,
  type AudioContextLifecycleState,
  type AudioEngineSnapshot,
  type BounceWavOptions,
  type CustomSampleCaptureResult,
  type IStudioAudioEngine,
  type MicPitchEvent,
  type MicPitchStatus,
  type ParrotCaptureResult,
  type ParrotRecordingOptions,
} from '../core/audioContract';
import {
  ALL_BAND_MEMBERS,
  ALL_DRUM_LANES,
  BEATS_PER_BAR,
  DRUM_STEP_COUNT,
  DRUM_STEP_COUNT_16,
  DrumLaneMeta,
  TOTAL_LOOP_BEATS,
  addRecordedLayer,
  audibleNotesInSection,
  clampBpm,
  cloneDrumPattern,
  cloneDrumPattern16,
  collapseDrum16To8,
  createBlankSong,
  createEmptyDrumPattern,
  createEmptyDrumPattern16,
  createNoteEvent,
  expandDrum8To16,
  generateId,
  getDrumResolution,
  getMasterFxSettings,
  getMemberVolume,
  getSectionData,
  getSwingAmount,
  hasSectionBContent,
  isMemberAudible,
  quantizeNotesToGrid,
  wrappedBeat,
} from '../core/models';
import type {
  BandMember,
  BandVibe,
  CalloutId,
  CustomSampleMetadata,
  DrumLane,
  DrumPattern,
  DrumResolution,
  MasterFxSettings,
  NoteEvent,
  ParrotVoiceFX,
  RecordingOutcome,
  SfxPadId,
  SongProject,
  SongSectionId,
  SynthVoice,
} from '../core/types';
import { AssetPlayer } from './AssetPlayer';
import {
  IosAudioRouteUnlocker,
  kickWebAudioContextSync,
  type PreferredAudioSessionMode,
} from './iosAudioUnlock';
import { MIC_WAVEFORM_BARS, MicCapture, friendlyMicErrorMessage } from './MicCapture';
import { MicPitchListener } from './MicPitchListener';
import { ParrotMixer, getParrotTriggerBeats } from './ParrotMixer';
import {
  autoTrimBounds,
  decodeWavOrAudio,
  detectPitchHz,
  encodeWav,
  extractWaveformPeaks,
  normalizeAudio,
  sliceFloat32,
  trimQuickVoice,
} from './SampleProcessor';
import { bounceSongToWav, drumGrooveVelocity } from './SongBouncer';
import {
  SynthEngine,
  bassPatchForVibe,
  melodicPatchForSynthVoice,
  type ActiveVoiceHandle,
} from './SynthEngine';

const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULER_LOOKAHEAD_SEC = 0.1;
const COUNT_IN_BEATS = 4;
/** Last half-beat of count-in beat 4 ([-0.5, 0)) snaps cleanly to beat 0.0 / step 0. */
const EARLY_GRACE_BEATS = 0.5;

// MARK: - Pure 4-Bar Recording Pass Recorder

/**
 * Pure state machine capturing live drum hits or melodic notes during a 4-bar pass.
 * Mirrors iOS `FourBarPass.swift` so early-stop commits every played note cleanly.
 */
export class FourBarRecorder {
  readonly member: BandMember;
  readonly voice: SynthVoice;
  readonly layerID: string;
  readonly drumResolution: DrumResolution;

  private drumHits: DrumPattern = createEmptyDrumPattern();
  private drumHits16: DrumPattern = createEmptyDrumPattern16();
  private drumHitCount = 0;
  private notes: NoteEvent[] = [];
  private held = new Map<number, number>(); // midiNote -> index in notes
  private heldRawStartBeat = new Map<number, number>(); // midiNote -> un-clamped press beat

  constructor(
    member: BandMember,
    voice: SynthVoice,
    drumResolution: DrumResolution = 8
  ) {
    this.member = member;
    this.voice = voice;
    this.drumResolution = drumResolution;
    this.layerID = generateId();
  }

  get capturedCount(): number {
    if (this.member === 'dinoDrummer') return this.drumHitCount;
    if (this.member === 'bassBear' || this.member === 'synthUnicorn') {
      return this.notes.length;
    }
    return 0;
  }

  static accepts(beat: number): boolean {
    return (
      Number.isFinite(beat) &&
      beat >= -EARLY_GRACE_BEATS &&
      beat < TOTAL_LOOP_BEATS
    );
  }

  static quantizedStep(beat: number): number {
    const step = Math.round(beat / 0.5) % DRUM_STEP_COUNT;
    return step < 0 ? step + DRUM_STEP_COUNT : step;
  }

  static quantizedStep16(beat: number): number {
    const step = Math.round(beat / 0.25) % DRUM_STEP_COUNT_16;
    return step < 0 ? step + DRUM_STEP_COUNT_16 : step;
  }

  recordDrumHit(lane: DrumLane, beat: number): boolean {
    if (this.member !== 'dinoDrummer' || !FourBarRecorder.accepts(beat)) {
      return false;
    }
    const step8 = beat < 0 ? 0 : FourBarRecorder.quantizedStep(beat);
    this.drumHits[lane][step8] = true;
    const step16 = beat < 0 ? 0 : FourBarRecorder.quantizedStep16(beat);
    this.drumHits16[lane][step16] = true;
    this.drumHitCount += 1;
    return true;
  }

  recordNoteOn(
    midiNote: number,
    velocity: number,
    beat: number,
    voiceOverride?: SynthVoice
  ): boolean {
    if (
      (this.member !== 'bassBear' && this.member !== 'synthUnicorn') ||
      !FourBarRecorder.accepts(beat)
    ) {
      return false;
    }
    const clampedMidi = Math.min(Math.max(Math.round(midiNote), 0), 127);
    this.recordNoteOff(clampedMidi, beat);

    const start = Math.max(0, beat);
    const note = createNoteEvent({
      midiNote: clampedMidi,
      velocity,
      startBeat: start,
      // Until key release, assume sustained to the end of the 4-bar loop
      durationBeats: Math.max(0.0625, TOTAL_LOOP_BEATS - start),
      instrumentVoice:
        this.member === 'synthUnicorn'
          ? (voiceOverride ?? this.voice)
          : this.voice,
      layerID: this.layerID,
    });
    this.notes.push(note);
    this.held.set(clampedMidi, this.notes.length - 1);
    this.heldRawStartBeat.set(clampedMidi, beat);
    return true;
  }

  recordNoteOff(midiNote: number, beat: number): boolean {
    const clampedMidi = Math.min(Math.max(Math.round(midiNote), 0), 127);
    const index = this.held.get(clampedMidi);
    if (index === undefined) return false;
    this.held.delete(clampedMidi);
    const rawStart = this.heldRawStartBeat.get(clampedMidi);
    this.heldRawStartBeat.delete(clampedMidi);

    const note = this.notes[index];
    if (rawStart !== undefined && rawStart < 0 && beat < 0) {
      // Played and released inside the beat-4 early grace window: preserve musical duration
      note.durationBeats = Math.max(0.25, beat - rawStart);
    } else {
      const end = Math.min(Math.max(beat, 0), TOTAL_LOOP_BEATS);
      note.durationBeats = Math.max(0.0625, end - note.startBeat);
    }
    return true;
  }

  /** Closes all still-held notes at `atBeat` when committing a recording pass early. */
  finalizeAt(atBeat: number): void {
    const end = Math.min(Math.max(atBeat, 0), TOTAL_LOOP_BEATS);
    for (const [midi, index] of this.held.entries()) {
      const note = this.notes[index];
      const rawStart = this.heldRawStartBeat.get(midi);
      if (rawStart !== undefined && rawStart < 0 && atBeat <= 0) {
        note.durationBeats = Math.max(0.25, atBeat - rawStart);
      } else {
        note.durationBeats = Math.max(0.0625, end - note.startBeat);
      }
    }
    this.held.clear();
    this.heldRawStartBeat.clear();
  }

  buildOutcome(project: SongProject): RecordingOutcome {
    const quantizeGrid =
      project.recordQuantize === '1/16'
        ? 0.25
        : project.recordQuantize === '1/8'
          ? 0.5
          : 0;
    const processedNotes =
      quantizeGrid > 0 ? quantizeNotesToGrid(this.notes, quantizeGrid) : this.notes;

    if (this.member === 'bassBear') {
      const merged =
        processedNotes.length === 0
          ? project.bassNotes
          : [...project.bassNotes, ...processedNotes].sort(
              (a, b) => a.startBeat - b.startBeat
            );
      return {
        kind: 'melodicNotes',
        notes: merged,
        recordedNoteCount: this.capturedCount,
      };
    }
    if (this.member === 'synthUnicorn') {
      const merged =
        processedNotes.length === 0
          ? project.synthNotes
          : [...project.synthNotes, ...processedNotes].sort(
              (a, b) => a.startBeat - b.startBeat
            );
      return {
        kind: 'melodicNotes',
        notes: merged,
        recordedNoteCount: this.capturedCount,
      };
    }

    if (this.drumResolution === 16) {
      const base16 = project.drumPattern16
        ? cloneDrumPattern16(project.drumPattern16)
        : expandDrum8To16(project.drumPattern);
      for (const lane of ALL_DRUM_LANES) {
        for (let step = 0; step < DRUM_STEP_COUNT_16; step++) {
          if (this.drumHits16[lane][step]) {
            base16[lane][step] = true;
          }
        }
      }
      return {
        kind: 'drumPattern',
        pattern: base16,
        recordedNoteCount: this.capturedCount,
      };
    }

    const mergedPattern = cloneDrumPattern(project.drumPattern);
    for (const lane of ALL_DRUM_LANES) {
      for (let step = 0; step < DRUM_STEP_COUNT; step++) {
        if (this.drumHits[lane][step]) {
          mergedPattern[lane][step] = true;
        }
      }
    }
    return {
      kind: 'drumPattern',
      pattern: mergedPattern,
      recordedNoteCount: this.capturedCount,
    };
  }
}

// MARK: - Full Web Audio Studio Engine

export class WebStudioAudioEngine implements IStudioAudioEngine {
  private ctx: AudioContext | null = null;
  private synth: SynthEngine | null = null;
  private readonly assets = new AssetPlayer();
  private readonly iosAudioRoute = new IosAudioRouteUnlocker();
  private readonly parrotMixer = new ParrotMixer();
  private readonly micCapture = new MicCapture();
  private readonly pitchListener = new MicPitchListener();

  private project: SongProject = createBlankSong('showtime', 110);
  private snapshot: AudioEngineSnapshot = {
    ...INITIAL_AUDIO_ENGINE_SNAPSHOT,
    activeWaveform: [...INITIAL_AUDIO_ENGINE_SNAPSHOT.activeWaveform],
  };

  // Pending buffers queued before AudioContext unlocks
  private pendingCustomSample: {
    metadata: CustomSampleMetadata;
    audioData: Blob | ArrayBuffer | AudioBuffer;
  } | null = null;
  private readonly pendingParrotAudio = new Map<
    string,
    Blob | ArrayBuffer | AudioBuffer
  >();

  // Preview source for SampleEditorModal range preview
  private activeSamplePreviewSource: AudioBufferSourceNode | null = null;

  // Transport & lookahead scheduler state
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private loopOriginSec = 0;
  private scheduledUpToBeat = 0;
  private lastEmittedBeatInt = -1;
  private lastEmittedStep = -1;
  private lastEmittedCountIn: number | null = null;
  private readonly scheduledVoices = new Set<ActiveVoiceHandle>();

  // 4-bar synchronized recording pass state
  private passRecorder: FourBarRecorder | null = null;
  private passBpm: number | null = null;
  private wasPlayingBeforePass = false;
  private passToken = 0;
  private parrotSyncArmed = false;
  private parrotSyncStarted = false;

  // Quick Parrot & Custom Sample capture state
  private quickParrotMaxSec = 12;
  private resumeAfterQuickParrot = false;
  private customSampleToken = 0;
  private parrotQuickToken = 0;

  // Subscribers
  private readonly listeners = new Set<(snapshot: AudioEngineSnapshot) => void>();
  private readonly beatListeners = new Set<
    (beat: number, bar: number, step: number) => void
  >();
  private readonly levelListeners = new Set<
    (micInputLevel: number, waveform: number[]) => void
  >();
  private readonly recordingListeners = new Set<
    (member: BandMember, outcome: RecordingOutcome) => void
  >();

  // MARK: - Lifecycle & AudioContext Unlock

  private getAudioContextCtor(): (new () => AudioContext) | null {
    if (typeof globalThis === 'undefined') return null;
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    return g.AudioContext ?? g.webkitAudioContext ?? null;
  }

  private isResumableState(ctx: AudioContext): boolean {
    const state = String(ctx.state);
    return state === 'suspended' || state === 'interrupted';
  }

  private preferredSessionMode(): PreferredAudioSessionMode {
    return this.micCapture.isCapturing ||
      this.pitchListener.isListening ||
      this.snapshot.isWaitingForMicPermission
      ? 'play-and-record'
      : 'playback';
  }

  private syncAudioSessionMode(): void {
    this.iosAudioRoute.setSessionMode(this.preferredSessionMode());
  }

  private syncUnlockStateFromContext(): void {
    const unlocked = Boolean(this.ctx && this.ctx.state === 'running');
    if (this.snapshot.isUnlocked !== unlocked) {
      this.snapshot = { ...this.snapshot, isUnlocked: unlocked };
      this.emitSnapshot();
    }
  }

  getAudioContextState(): AudioContextLifecycleState {
    if (this.ctx) {
      const raw = String(this.ctx.state);
      if (
        raw === 'running' ||
        raw === 'suspended' ||
        raw === 'interrupted' ||
        raw === 'closed'
      ) {
        return raw;
      }
      return 'unavailable';
    }
    return this.getAudioContextCtor() ? 'suspended' : 'unavailable';
  }

  private ensureContext(): AudioContext | null {
    // Always assert the preferred iOS audioSession category ('playback' by default so
    // iPhone/iPad Safari plays audibly even when Silent Mode is on) before touching Web Audio.
    this.syncAudioSessionMode();

    if (this.ctx) {
      if (this.isResumableState(this.ctx)) {
        kickWebAudioContextSync(this.ctx);
        void this.ctx
          .resume()
          .then(() => this.syncUnlockStateFromContext())
          .catch(() => this.syncUnlockStateFromContext());
      } else {
        this.syncUnlockStateFromContext();
      }
      return this.ctx;
    }

    const Ctor = this.getAudioContextCtor();
    if (!Ctor) return null;

    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.synth = new SynthEngine(ctx, ctx.destination);
      this.applyMixerAndFxToSynth();
      ctx.onstatechange = () => {
        if (this.ctx === ctx) {
          const state = String(ctx.state);
          if (state === 'interrupted' || state === 'suspended') {
            this.iosAudioRoute.resetForForeground();
          } else if (state === 'running') {
            this.syncAudioSessionMode();
          }
          this.syncUnlockStateFromContext();
        }
      };
      if (this.isResumableState(ctx)) {
        kickWebAudioContextSync(ctx);
        void ctx
          .resume()
          .then(() => this.syncUnlockStateFromContext())
          .catch(() => this.syncUnlockStateFromContext());
      }
      this.syncUnlockStateFromContext();
      this.assets.preloadVibe(ctx, this.project.vibe);
      void this.flushPendingBuffers();
      return ctx;
    } catch {
      return null;
    }
  }

  private async flushPendingBuffers(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;

    if (this.pendingCustomSample) {
      const pending = this.pendingCustomSample;
      this.pendingCustomSample = null;
      await this.loadCustomSampleBuffer(pending.metadata, pending.audioData);
    }

    if (this.pendingParrotAudio.size > 0) {
      const entries = Array.from(this.pendingParrotAudio.entries());
      this.pendingParrotAudio.clear();
      for (const [clipId, data] of entries) {
        await this.setParrotClipAudio(clipId, data);
      }
    }
  }

  async unlock(): Promise<void> {
    // Synchronously configure iOS AudioSession ('playback') and prime the hardware route
    // inside the active user gesture BEFORE awaiting any Promise.
    this.iosAudioRoute.unlockOnGesture(this.preferredSessionMode());
    const ctx = this.ensureContext();
    if (ctx && this.isResumableState(ctx)) {
      kickWebAudioContextSync(ctx);
      try {
        // Race resume() with a short timeout so transport never deadlocks if a non-activating
        // touchstart/pointerdown event leaves Safari's resume() promise pending until touchend/click.
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 180)),
        ]);
      } catch {
        // Browser may require another user gesture
      }
    }
    this.syncUnlockStateFromContext();
  }

  /** Monotonic clock in seconds (Web Audio clock when live, Date.now fallback in jsdom/headless). */
  private nowSec(): number {
    if (this.ctx) {
      return this.ctx.currentTime;
    }
    return Date.now() / 1000;
  }

  private activeBpm(): number {
    return clampBpm(this.passBpm ?? this.project.bpm);
  }

  private beatDurationSec(bpm = this.activeBpm()): number {
    return 60 / bpm;
  }

  /** Current continuous timeline beat since transport start (negative during count-in). */
  private currentTimelineBeat(): number {
    if (!this.snapshot.isPlaying) return 0;
    return (this.nowSec() - this.loopOriginSec) / this.beatDurationSec();
  }

  // MARK: - Live Instruments

  playDrum(
    lane: DrumLane,
    velocity = 110,
    options?: { recordable?: boolean; bypassMixer?: boolean }
  ): void {
    if (velocity <= 0) return;
    const ctx = this.ensureContext();
    if (ctx && this.synth) {
      this.synth.playDrum(
        lane,
        this.project.vibe,
        velocity,
        ctx.currentTime,
        Boolean(options?.bypassMixer)
      );
    }
    if (this.pitchListener.isListening) {
      this.pitchListener.suppressFor(180);
    }

    if (
      options?.recordable !== false &&
      this.passRecorder &&
      this.passRecorder.member === 'dinoDrummer' &&
      this.snapshot.isPlaying
    ) {
      const recorded = this.passRecorder.recordDrumHit(
        lane,
        this.currentTimelineBeat()
      );
      if (recorded) {
        this.snapshot = {
          ...this.snapshot,
          recordingNoteCount: this.passRecorder.capturedCount,
        };
        this.emitSnapshot();
      }
    }
  }

  noteOn(
    member: BandMember,
    midiNote: number,
    velocity = 100,
    voiceOverride?: SynthVoice,
    options?: { bypassMixer?: boolean }
  ): void {
    if (velocity <= 0) {
      this.noteOff(member, midiNote);
      return;
    }

    if (member === 'dinoDrummer') {
      const matched = ALL_DRUM_LANES.find(
        (lane) => DrumLaneMeta[lane].midiNote === midiNote
      );
      if (matched) {
        this.playDrum(matched, velocity, {
          bypassMixer: options?.bypassMixer,
        });
      }
      return;
    }

    const ctx = this.ensureContext();
    if (ctx && this.synth) {
      const patch =
        member === 'bassBear'
          ? bassPatchForVibe(this.project.vibe)
          : melodicPatchForSynthVoice(voiceOverride ?? this.project.synthVoice);
      const voiceKey = `${member}:${Math.round(midiNote)}`;
      this.synth.noteOn(
        voiceKey,
        patch,
        midiNote,
        velocity,
        ctx.currentTime,
        Boolean(options?.bypassMixer)
      );
    }

    if (this.pitchListener.isListening) {
      this.pitchListener.suppressFor(220);
    }

    if (
      this.passRecorder &&
      this.passRecorder.member === member &&
      this.snapshot.isPlaying
    ) {
      const recorded = this.passRecorder.recordNoteOn(
        midiNote,
        velocity,
        this.currentTimelineBeat(),
        voiceOverride
      );
      if (recorded) {
        this.snapshot = {
          ...this.snapshot,
          recordingNoteCount: this.passRecorder.capturedCount,
        };
        this.emitSnapshot();
      }
    }
  }

  noteOff(member: BandMember, midiNote: number): void {
    if (member === 'dinoDrummer') return;
    if (this.ctx && this.synth) {
      const voiceKey = `${member}:${Math.round(midiNote)}`;
      this.synth.noteOff(voiceKey, this.ctx.currentTime);
    }

    if (
      this.passRecorder &&
      this.passRecorder.member === member &&
      this.snapshot.isPlaying
    ) {
      this.passRecorder.recordNoteOff(midiNote, this.currentTimelineBeat());
    }
  }

  // MARK: - Project Sync & Transport

  setProject(project: SongProject): void {
    const prevBpm = this.activeBpm();
    this.project = project;
    const nextBpm = clampBpm(project.bpm);

    // Keep custom sampler settings in sync when user toggles Loop or edits root pitch
    if (this.synth && project.customSample) {
      this.synth.updateCustomSampleSettings(
        project.customSample.rootMidiNote,
        project.customSample.loopEnabled
      );
    }

    this.applyMixerAndFxToSynth();

    // Re-anchor scheduler smoothly if BPM changed mid-playback (and not locked by recording pass)
    if (this.snapshot.isPlaying && this.passBpm === null && nextBpm !== prevBpm) {
      const now = this.nowSec();
      const beatNow = (now - this.loopOriginSec) / this.beatDurationSec(prevBpm);
      this.loopOriginSec = now - beatNow * this.beatDurationSec(nextBpm);
    }

    if (this.snapshot.bpm !== nextBpm || this.snapshot.vibe !== project.vibe) {
      this.snapshot = {
        ...this.snapshot,
        bpm: nextBpm,
        vibe: project.vibe,
      };
      this.emitSnapshot();
    }
  }

  async startTransport(): Promise<void> {
    await this.unlock();
    if (this.snapshot.isRecordingParrot && this.snapshot.parrotRecordingMode === 'quick') {
      void this.stopParrotRecording();
    }
    if (this.snapshot.isPlaying) return;

    this.beginScheduler(false);
    this.emitSnapshot();
  }

  stopTransport(): void {
    this.stopSamplePreview();
    this.parrotMixer.stopPreview();
    this.parrotMixer.stopAllScheduled();
    this.releaseScheduledVoices();
    this.synth?.releaseAllLiveVoices();

    if (this.snapshot.recordingMember !== null) {
      this.clearPassState();
    }

    this.stopScheduler();
    this.snapshot = {
      ...this.snapshot,
      isPlaying: false,
      currentBeat: 0,
      currentBar: 0,
      currentStep: 0,
      countInBeat: null,
      recordingMember: null,
      recordingNoteCount: 0,
      isRecordingParrot:
        this.snapshot.parrotRecordingMode === 'sync'
          ? false
          : this.snapshot.isRecordingParrot,
      parrotRecordingMode:
        this.snapshot.parrotRecordingMode === 'sync'
          ? null
          : this.snapshot.parrotRecordingMode,
    };
    this.emitSnapshot();
  }

  setBpm(bpm: number): void {
    const clamped = clampBpm(bpm);
    const prevBpm = this.activeBpm();
    this.project = { ...this.project, bpm: clamped };

    if (this.snapshot.isPlaying && this.passBpm === null && clamped !== prevBpm) {
      const now = this.nowSec();
      const beatNow = (now - this.loopOriginSec) / this.beatDurationSec(prevBpm);
      this.loopOriginSec = now - beatNow * this.beatDurationSec(clamped);
    }

    if (this.snapshot.bpm !== clamped) {
      this.snapshot = { ...this.snapshot, bpm: clamped };
      this.emitSnapshot();
    }
    this.applyMixerAndFxToSynth();
  }

  private applyMixerAndFxToSynth(): void {
    if (!this.synth) return;
    for (const member of ALL_BAND_MEMBERS) {
      this.synth.setMemberVolume(member, getMemberVolume(this.project, member));
    }
    this.synth.setMasterFx(getMasterFxSettings(this.project), this.activeBpm());
  }

  setMemberVolume(member: BandMember, volume: number): void {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1));
    this.project = {
      ...this.project,
      memberVolumes: {
        ...(this.project.memberVolumes ?? {}),
        [member]: clamped,
      },
    };
    this.synth?.setMemberVolume(member, clamped);
  }

  setMasterFx(fx: Partial<MasterFxSettings>): void {
    const merged: MasterFxSettings = {
      ...getMasterFxSettings(this.project),
      ...fx,
    };
    this.project = {
      ...this.project,
      fxSettings: merged,
    };
    this.synth?.setMasterFx(merged, this.activeBpm());
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    const analyser = this.synth?.analyser;
    if (!analyser || typeof analyser.getByteFrequencyData !== 'function') {
      return false;
    }
    try {
      analyser.getByteFrequencyData(target);
      return true;
    } catch {
      return false;
    }
  }

  getTimeDomainData(target: Uint8Array<ArrayBuffer>): boolean {
    const analyser = this.synth?.analyser;
    if (!analyser || typeof analyser.getByteTimeDomainData !== 'function') {
      return false;
    }
    try {
      analyser.getByteTimeDomainData(target);
      return true;
    } catch {
      return false;
    }
  }

  setVibe(vibe: BandVibe): void {
    this.project = { ...this.project, vibe };
    if (this.ctx) {
      this.assets.preloadVibe(this.ctx, vibe);
    }
    if (this.snapshot.vibe !== vibe) {
      this.snapshot = { ...this.snapshot, vibe };
      this.emitSnapshot();
    }
  }

  // MARK: - Bundled SFX & AU TTS Callouts

  triggerSfx(padId: SfxPadId): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.synth) return;
    if (this.pitchListener.isListening) {
      this.pitchListener.suppressFor(300);
    }
    this.assets.playSfx(ctx, this.synth.masterInput, padId);
  }

  triggerCallout(calloutId: CalloutId): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.synth) return;
    if (this.pitchListener.isListening) {
      this.pitchListener.suppressFor(600);
    }
    this.assets.playCallout(ctx, this.synth.masterInput, calloutId);
  }

  // MARK: - 4-Bar Synchronized Loop Recording

  async startFourBarRecording(member: BandMember): Promise<void> {
    await this.unlock();
    if (this.snapshot.isRecordingParrot && this.snapshot.parrotRecordingMode === 'quick') {
      this.cancelParrotRecording({ resumePlayback: false });
    }
    if (this.snapshot.isSamplingCustomSound) {
      this.cancelCustomSampleRecording();
    }

    const wasPlaying =
      this.snapshot.recordingMember === null
        ? this.snapshot.isPlaying
        : this.wasPlayingBeforePass;

    this.clearPassState();
    this.wasPlayingBeforePass = wasPlaying;
    this.passBpm = clampBpm(this.project.bpm);
    this.passToken += 1;
    const token = this.passToken;

    if (member === 'sillyParrot') {
      this.snapshot = {
        ...this.snapshot,
        recordingMember: 'sillyParrot',
        isRecordingParrot: true,
        parrotRecordingMode: 'sync',
        isWaitingForMicPermission: true,
        parrotIssue: null,
        recordingNoteCount: 0,
        activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
      };
      this.emitSnapshot();

      const ctx = this.ensureContext();
      if (!ctx) {
        this.failSyncParrot('Microphone recording is not available in this environment.');
        return;
      }

      const loopSec = TOTAL_LOOP_BEATS * this.beatDurationSec(this.passBpm);
      const countInSec = COUNT_IN_BEATS * this.beatDurationSec(this.passBpm);
      this.iosAudioRoute.setSessionMode('play-and-record');
      try {
        await this.micCapture.start(ctx, {
          maxDurationSec: countInSec + loopSec + 0.6,
          waveformMode: 'progress',
          onTelemetry: (tel) => {
            if (this.passToken !== token || this.snapshot.recordingMember !== 'sillyParrot') {
              return;
            }
            this.snapshot = {
              ...this.snapshot,
              micInputLevel: tel.micInputLevel,
              activeWaveform: tel.waveform,
            };
            this.emitLevel(tel.micInputLevel, tel.waveform);
            this.emitSnapshot();
          },
        });
      } catch (err) {
        if (this.passToken !== token) return;
        this.failSyncParrot(friendlyMicErrorMessage(err));
        return;
      }

      if (this.passToken !== token) {
        this.micCapture.cancel();
        return;
      }

      this.parrotSyncArmed = true;
      this.parrotSyncStarted = false;
      this.snapshot = {
        ...this.snapshot,
        isWaitingForMicPermission: false,
      };
      this.beginScheduler(true);
      this.emitSnapshot();
      return;
    }

    // Drums, Bass Bear, or Synth Unicorn 4-bar recording pass
    const voice: SynthVoice =
      member === 'bassBear' ? 'funkyPiano' : this.project.synthVoice;
    this.passRecorder = new FourBarRecorder(
      member,
      voice,
      getDrumResolution(this.project)
    );
    this.snapshot = {
      ...this.snapshot,
      recordingMember: member,
      recordingNoteCount: 0,
    };
    this.beginScheduler(true);
    this.emitSnapshot();
  }

  /**
   * Commits every note / drum hit already captured when stopping a 4-bar recording pass early.
   * Never discards played notes! Cancels cleanly only if nothing was recorded yet.
   */
  finishRecordingEarly(): void {
    const member = this.snapshot.recordingMember;
    if (!member) return;

    if (member === 'sillyParrot') {
      const timelineBeat = this.currentTimelineBeat();
      if (this.parrotSyncStarted && timelineBeat > 0.25) {
        this.finishSyncParrotPass();
      } else {
        this.cancelRecording();
      }
      return;
    }

    if (!this.passRecorder || this.passRecorder.capturedCount <= 0) {
      this.cancelRecording();
      return;
    }

    this.passRecorder.finalizeAt(this.currentTimelineBeat());
    this.commitInstrumentPass();
  }

  cancelRecording(): void {
    if (this.snapshot.recordingMember === null) return;
    const wasCountingIn = this.snapshot.countInBeat !== null;
    const shouldKeepPlaying = this.wasPlayingBeforePass;

    this.clearPassState();

    if (!shouldKeepPlaying) {
      this.stopScheduler();
      this.parrotMixer.stopAllScheduled();
      this.releaseScheduledVoices();
      this.snapshot = {
        ...this.snapshot,
        isPlaying: false,
        currentBeat: 0,
        currentBar: 0,
        currentStep: 0,
        countInBeat: null,
        recordingMember: null,
        recordingNoteCount: 0,
        isRecordingParrot: false,
        parrotRecordingMode: null,
        micInputLevel: 0,
      };
    } else if (wasCountingIn) {
      // Skip the rest of the cancelled count-in and resume cleanly on bar 1
      this.beginScheduler(false);
    }
    this.emitSnapshot();
  }

  private commitInstrumentPass(): void {
    const member = this.snapshot.recordingMember;
    const recorder = this.passRecorder;
    if (!member || !recorder) return;

    const outcome = recorder.buildOutcome(this.project);

    // Apply immediately to engine's internal project copy so the next loop plays it seamlessly
    if (outcome.kind === 'drumPattern') {
      if (outcome.pattern.kick.length === DRUM_STEP_COUNT_16) {
        this.project = {
          ...this.project,
          drumResolution: 16,
          drumPattern16: outcome.pattern,
          drumPattern: collapseDrum16To8(outcome.pattern),
        };
      } else {
        this.project = {
          ...this.project,
          drumPattern: outcome.pattern,
          drumPattern16: expandDrum8To16(outcome.pattern),
        };
      }
    } else if (outcome.kind === 'melodicNotes') {
      this.project = addRecordedLayer(this.project, member, outcome.notes);
    }

    this.clearPassState();
    this.emitSnapshot();
    this.emitRecordingComplete(member, outcome);
  }

  private finishSyncParrotPass(): void {
    const bpm = this.activeBpm();
    const loopSec = TOTAL_LOOP_BEATS * this.beatDurationSec(bpm);
    const sampleRate = this.micCapture.currentSampleRate || 48000;
    const targetFrames = Math.round(loopSec * sampleRate);

    const captured = this.micCapture.stopAndExtractSinceSyncMark(targetFrames);
    this.clearPassState();

    if (captured.samples.length < Math.round(0.1 * captured.sampleRate)) {
      this.snapshot = {
        ...this.snapshot,
        parrotIssue: 'Could not hear your voice — try speaking a bit closer to the mic!',
      };
      this.emitSnapshot();
      return;
    }

    // Polish: normalize gently & fade edges click-free
    const normalized = normalizeAudio(captured.samples, 0.85);
    const fadeFrames = Math.min(240, Math.floor(normalized.length / 2));
    for (let i = 0; i < fadeFrames; i++) {
      const g = i / fadeFrames;
      normalized[i] *= g;
      normalized[normalized.length - 1 - i] *= g;
    }

    const clipId = generateId();
    const filename = `parrot-${clipId}.wav`;
    const audioBlob = encodeWav([normalized], captured.sampleRate);
    const durationSec = normalized.length / captured.sampleRate;

    if (this.ctx) {
      const audioBuf = this.ctx.createBuffer(1, normalized.length, captured.sampleRate);
      audioBuf.copyToChannel(new Float32Array(normalized), 0);
      this.parrotMixer.setClipBuffer(clipId, audioBuf, filename);
    }

    this.emitSnapshot();
    this.emitRecordingComplete('sillyParrot', {
      kind: 'parrotAudio',
      clipId,
      filename,
      audioBlob,
      durationSec,
      isQuickClip: false,
    });
  }

  private failSyncParrot(message: string): void {
    this.clearPassState();
    if (!this.wasPlayingBeforePass) {
      this.stopScheduler();
      this.snapshot = {
        ...this.snapshot,
        isPlaying: false,
        currentBeat: 0,
        currentBar: 0,
        currentStep: 0,
        countInBeat: null,
      };
    }
    this.snapshot = {
      ...this.snapshot,
      parrotIssue: message,
    };
    this.emitSnapshot();
  }

  private clearPassState(): void {
    this.passToken += 1;
    if (this.parrotSyncArmed) {
      this.micCapture.cancel();
      this.parrotSyncArmed = false;
      this.parrotSyncStarted = false;
    }
    // Smoothly re-anchor transport clock if project BPM changed during a locked recording pass
    if (
      this.snapshot.isPlaying &&
      this.passBpm !== null &&
      clampBpm(this.project.bpm) !== this.passBpm
    ) {
      const now = this.nowSec();
      const beatNow = (now - this.loopOriginSec) / this.beatDurationSec(this.passBpm);
      this.loopOriginSec =
        now - beatNow * this.beatDurationSec(clampBpm(this.project.bpm));
    }
    this.passRecorder = null;
    this.passBpm = null;
    this.snapshot = {
      ...this.snapshot,
      recordingMember: null,
      countInBeat: null,
      recordingNoteCount: 0,
      isWaitingForMicPermission:
        this.snapshot.parrotRecordingMode === 'sync'
          ? false
          : this.snapshot.isWaitingForMicPermission,
      isRecordingParrot:
        this.snapshot.parrotRecordingMode === 'sync'
          ? false
          : this.snapshot.isRecordingParrot,
      parrotRecordingMode:
        this.snapshot.parrotRecordingMode === 'sync'
          ? null
          : this.snapshot.parrotRecordingMode,
      micInputLevel: 0,
    };
    this.syncAudioSessionMode();
  }

  // MARK: - Tuned Sound Sampler ("My Sound")

  async startCustomSampleRecording(maxSeconds = 4): Promise<void> {
    this.customSampleToken += 1;
    const token = this.customSampleToken;

    await this.unlock();
    if (this.customSampleToken !== token) return;

    this.stopSamplePreview();
    if (this.snapshot.isRecordingParrot) {
      this.cancelParrotRecording({ resumePlayback: false });
    }
    if (this.snapshot.recordingMember !== null) this.cancelRecording();
    if (this.snapshot.isPlaying) this.stopTransport();
    if (this.pitchListener.isListening) this.pitchListener.stop();

    const clampedMax = Math.min(Math.max(Number.isFinite(maxSeconds) ? maxSeconds : 4, 2), 10);

    // Synchronous buffer reset BEFORE arming (never reuse prior capture)
    this.micCapture.resetBufferSync();

    this.snapshot = {
      ...this.snapshot,
      isSamplingCustomSound: true,
      isWaitingForMicPermission: true,
      sampleRecordingProgress: 0,
      customSampleIssue: null,
      micInputLevel: 0,
      activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
    };
    this.emitSnapshot();

    const ctx = this.ensureContext();
    if (!ctx) {
      this.snapshot = {
        ...this.snapshot,
        isSamplingCustomSound: false,
        isWaitingForMicPermission: false,
        sampleRecordingProgress: 0,
        customSampleIssue:
          'Microphone sampling is not available in this browser environment.',
      };
      this.emitSnapshot();
      return;
    }

    this.iosAudioRoute.setSessionMode('play-and-record');
    try {
      await this.micCapture.start(ctx, {
        maxDurationSec: clampedMax,
        waveformMode: 'progress',
        onTelemetry: (tel) => {
          if (this.customSampleToken !== token || !this.snapshot.isSamplingCustomSound) {
            return;
          }
          this.snapshot = {
            ...this.snapshot,
            micInputLevel: tel.micInputLevel,
            sampleRecordingProgress: tel.progress,
            activeWaveform: tel.waveform,
          };
          this.emitLevel(tel.micInputLevel, tel.waveform);
          this.emitSnapshot();
        },
        onMaxDurationReached: () => {
          if (this.customSampleToken !== token) return;
          // Mic hardware is already released; progress is 1.0 ready for stopCustomSampleRecording()
          this.snapshot = {
            ...this.snapshot,
            sampleRecordingProgress: 1,
            micInputLevel: 0,
          };
          this.syncAudioSessionMode();
          this.emitSnapshot();
        },
      });
    } catch (err) {
      if (this.customSampleToken !== token) return;
      this.snapshot = {
        ...this.snapshot,
        isSamplingCustomSound: false,
        isWaitingForMicPermission: false,
        sampleRecordingProgress: 0,
        micInputLevel: 0,
        customSampleIssue: friendlyMicErrorMessage(err),
      };
      this.syncAudioSessionMode();
      this.emitSnapshot();
      return;
    }

    if (this.customSampleToken !== token) {
      this.micCapture.cancel();
      this.syncAudioSessionMode();
      return;
    }

    this.snapshot = {
      ...this.snapshot,
      isWaitingForMicPermission: false,
    };
    this.emitSnapshot();
  }

  cancelCustomSampleRecording(): void {
    this.customSampleToken += 1;
    if (!this.snapshot.isSamplingCustomSound) return;

    this.micCapture.cancel();
    this.snapshot = {
      ...this.snapshot,
      isSamplingCustomSound: false,
      isWaitingForMicPermission: false,
      sampleRecordingProgress: 0,
      micInputLevel: 0,
      activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
    };
    this.syncAudioSessionMode();
    this.emitSnapshot();
  }

  async stopCustomSampleRecording(): Promise<CustomSampleCaptureResult | null> {
    if (!this.snapshot.isSamplingCustomSound) return null;
    this.customSampleToken += 1;

    const captured = this.micCapture.stop();
    const emptyWave = Array.from({ length: MIC_WAVEFORM_BARS }, () => 0);

    this.snapshot = {
      ...this.snapshot,
      isSamplingCustomSound: false,
      isWaitingForMicPermission: false,
      sampleRecordingProgress: 0,
      micInputLevel: 0,
      activeWaveform: emptyWave,
    };
    this.syncAudioSessionMode();

    // Validate captured audio
    let peak = 0;
    for (let i = 0; i < captured.samples.length; i++) {
      const mag = Math.abs(captured.samples[i]);
      if (mag > peak) peak = mag;
    }

    const minFrames = Math.round(0.05 * captured.sampleRate);
    if (captured.samples.length < minFrames || peak < 0.004) {
      this.snapshot = {
        ...this.snapshot,
        customSampleIssue:
          'Could not hear a sound — get closer to the mic and make a loud noise!',
      };
      this.emitSnapshot();
      return null;
    }

    const sampleRate = captured.sampleRate;
    const rawMono = captured.samples;
    const bounds = autoTrimBounds(rawMono, sampleRate);
    const sliced = sliceFloat32(rawMono, sampleRate, bounds.startSec, bounds.endSec);
    const normalized = normalizeAudio(sliced);

    // Re-apply tiny 4 ms edge fades after normalization to guarantee zero click
    const fadeFrames = Math.min(
      Math.round(0.004 * sampleRate),
      Math.floor(normalized.length / 2)
    );
    for (let i = 0; i < fadeFrames; i++) {
      const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeFrames);
      normalized[i] *= g;
      normalized[normalized.length - 1 - i] *= g;
    }

    const pitch = detectPitchHz(normalized, sampleRate);
    const waveformPeaks = extractWaveformPeaks(rawMono, 72);

    const id = generateId();
    const filename = `sample-${id}.wav`;
    const rawFilename = `raw-${id}.wav`;
    const trimmedBlob = encodeWav([normalized], sampleRate);
    const rawBlob = encodeWav([rawMono], sampleRate);

    const metadata: CustomSampleMetadata = {
      id,
      name: 'My Sound',
      emoji: '🎙️',
      filename,
      rawFilename,
      rootMidiNote: pitch.rootMidiNote,
      detectedPitchHz: pitch.frequencyHz,
      loopEnabled: false,
      durationSec: normalized.length / sampleRate,
      trimStartSec: bounds.startSec,
      trimEndSec: bounds.endSec,
    };

    // Load straight into the live synth so the keyboard plays the fresh sound immediately
    if (this.ctx && this.synth) {
      const buf = this.ctx.createBuffer(1, normalized.length, sampleRate);
      buf.copyToChannel(new Float32Array(normalized), 0);
      this.synth.setCustomSample(buf, metadata.rootMidiNote, metadata.loopEnabled);
    }

    this.snapshot = {
      ...this.snapshot,
      customSampleIssue: null,
    };
    this.emitSnapshot();

    return {
      metadata,
      trimmedBlob,
      rawBlob,
      waveformPeaks,
    };
  }

  async loadCustomSampleBuffer(
    metadata: CustomSampleMetadata,
    audioData: Blob | ArrayBuffer | AudioBuffer
  ): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.synth) {
      this.pendingCustomSample = { metadata, audioData };
      return;
    }
    const decoded = await decodeWavOrAudio(ctx, audioData);
    this.synth.setCustomSample(decoded, metadata.rootMidiNote, metadata.loopEnabled);
  }

  clearCustomSample(): void {
    this.pendingCustomSample = null;
    this.synth?.clearCustomSample();
  }

  async previewSampleRange(
    audioData: Blob | ArrayBuffer | AudioBuffer,
    startSec: number,
    endSec: number
  ): Promise<void> {
    this.stopSamplePreview();
    await this.unlock();
    const ctx = this.ensureContext();
    if (!ctx || !this.synth) return;

    try {
      const decoded = await decodeWavOrAudio(ctx, audioData);
      const safeStart = Math.min(Math.max(0, startSec), decoded.duration);
      const safeEnd = Math.min(Math.max(safeStart + 0.04, endSec), decoded.duration);
      const duration = Math.max(0.04, safeEnd - safeStart);

      const source = ctx.createBufferSource();
      source.buffer = decoded;

      const gain = ctx.createGain();
      const t = ctx.currentTime;
      const fade = Math.min(0.008, duration * 0.2);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.9, t + fade);
      gain.gain.setValueAtTime(0.9, t + duration - fade);
      gain.gain.linearRampToValueAtTime(0.0001, t + duration);

      source.connect(gain);
      gain.connect(this.synth.masterInput);
      source.start(t, safeStart, duration);

      this.activeSamplePreviewSource = source;
      source.onended = () => {
        if (this.activeSamplePreviewSource === source) {
          this.activeSamplePreviewSource = null;
        }
      };
    } catch {
      // Ignore decode/preview errors gracefully
    }
  }

  stopSamplePreview(): void {
    if (this.activeSamplePreviewSource) {
      try {
        this.activeSamplePreviewSource.stop();
      } catch {
        // Already ended
      }
      this.activeSamplePreviewSource = null;
    }
  }

  // MARK: - Silly Parrot Vocal Sampler

  async startParrotRecording(options?: ParrotRecordingOptions): Promise<void> {
    const mode = options?.mode ?? 'quick';
    if (mode === 'sync') {
      await this.startFourBarRecording('sillyParrot');
      return;
    }

    await this.unlock();
    if (this.snapshot.isRecordingParrot) return;
    if (this.snapshot.recordingMember !== null) this.cancelRecording();
    if (this.snapshot.isSamplingCustomSound) {
      this.cancelCustomSampleRecording();
    }
    if (this.pitchListener.isListening) this.pitchListener.stop();

    // Pause band while recording a free-length quick clip so speakers don't bleed into the voice
    this.resumeAfterQuickParrot = this.snapshot.isPlaying;
    if (this.snapshot.isPlaying) {
      this.stopTransport();
    }

    const maxSec = Math.min(Math.max(options?.maxSeconds ?? 12, 1), 12);
    this.quickParrotMaxSec = maxSec;
    this.parrotQuickToken += 1;
    const token = this.parrotQuickToken;

    // Synchronous buffer reset BEFORE arming
    this.micCapture.resetBufferSync();

    this.snapshot = {
      ...this.snapshot,
      isRecordingParrot: true,
      parrotRecordingMode: 'quick',
      isWaitingForMicPermission: true,
      parrotIssue: null,
      micInputLevel: 0,
      activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
    };
    this.emitSnapshot();

    const ctx = this.ensureContext();
    if (!ctx) {
      this.snapshot = {
        ...this.snapshot,
        isRecordingParrot: false,
        parrotRecordingMode: null,
        isWaitingForMicPermission: false,
        parrotIssue: 'Microphone recording is not available in this browser environment.',
      };
      this.emitSnapshot();
      return;
    }

    this.iosAudioRoute.setSessionMode('play-and-record');
    try {
      await this.micCapture.start(ctx, {
        maxDurationSec: maxSec,
        waveformMode: 'rolling',
        onTelemetry: (tel) => {
          if (this.parrotQuickToken !== token || !this.snapshot.isRecordingParrot) {
            return;
          }
          this.snapshot = {
            ...this.snapshot,
            micInputLevel: tel.micInputLevel,
            activeWaveform: tel.waveform,
          };
          this.emitLevel(tel.micInputLevel, tel.waveform);
          this.emitSnapshot();
        },
        onMaxDurationReached: () => {
          if (this.parrotQuickToken !== token || !this.snapshot.isRecordingParrot) {
            return;
          }
          void this.finalizeQuickParrotRecording(true);
        },
      });
    } catch (err) {
      if (this.parrotQuickToken !== token) return;
      const shouldResume = this.resumeAfterQuickParrot;
      this.resumeAfterQuickParrot = false;
      this.snapshot = {
        ...this.snapshot,
        isRecordingParrot: false,
        parrotRecordingMode: null,
        isWaitingForMicPermission: false,
        micInputLevel: 0,
        parrotIssue: friendlyMicErrorMessage(err),
      };
      this.syncAudioSessionMode();
      this.emitSnapshot();
      if (shouldResume) void this.startTransport();
      return;
    }

    if (this.parrotQuickToken !== token) {
      this.micCapture.cancel();
      this.syncAudioSessionMode();
      return;
    }

    this.snapshot = {
      ...this.snapshot,
      isWaitingForMicPermission: false,
    };
    this.emitSnapshot();
  }

  async stopParrotRecording(): Promise<ParrotCaptureResult | null> {
    if (!this.snapshot.isRecordingParrot) return null;

    if (this.snapshot.parrotRecordingMode === 'sync') {
      const bpm = this.activeBpm();
      const loopSec = TOTAL_LOOP_BEATS * this.beatDurationSec(bpm);
      const sampleRate = this.micCapture.currentSampleRate || 48000;
      const targetFrames = Math.round(loopSec * sampleRate);
      const captured = this.micCapture.stopAndExtractSinceSyncMark(targetFrames);
      this.clearPassState();

      if (captured.samples.length < Math.round(0.1 * captured.sampleRate)) {
        this.snapshot = {
          ...this.snapshot,
          parrotIssue: 'Could not hear your voice — try speaking a bit louder!',
        };
        this.emitSnapshot();
        return null;
      }

      const normalized = normalizeAudio(captured.samples, 0.85);
      const clipId = generateId();
      const filename = `parrot-${clipId}.wav`;
      const audioBlob = encodeWav([normalized], captured.sampleRate);
      const durationSec = normalized.length / captured.sampleRate;

      if (this.ctx) {
        const buf = this.ctx.createBuffer(1, normalized.length, captured.sampleRate);
        buf.copyToChannel(new Float32Array(normalized), 0);
        this.parrotMixer.setClipBuffer(clipId, buf, filename);
      }

      this.emitSnapshot();
      return { clipId, filename, audioBlob, durationSec, isQuickClip: false };
    }

    return this.finalizeQuickParrotRecording(false);
  }

  private async finalizeQuickParrotRecording(
    emitOutcomeEvent: boolean
  ): Promise<ParrotCaptureResult | null> {
    if (!this.snapshot.isRecordingParrot) return null;
    this.parrotQuickToken += 1;

    const captured = this.micCapture.stop();
    const shouldResume = this.resumeAfterQuickParrot;
    this.resumeAfterQuickParrot = false;

    this.snapshot = {
      ...this.snapshot,
      isRecordingParrot: false,
      parrotRecordingMode: null,
      isWaitingForMicPermission: false,
      micInputLevel: 0,
      activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
    };
    this.syncAudioSessionMode();

    const trimmed = trimQuickVoice(
      captured.samples,
      captured.sampleRate,
      this.quickParrotMaxSec
    );
    if (!trimmed) {
      this.snapshot = {
        ...this.snapshot,
        parrotIssue: 'Could not hear your voice — try getting closer and speaking up!',
      };
      this.emitSnapshot();
      if (shouldResume) void this.startTransport();
      return null;
    }

    const clipId = generateId();
    const filename = `parrot-${clipId}.wav`;
    const audioBlob = encodeWav([trimmed], captured.sampleRate);
    const durationSec = trimmed.length / captured.sampleRate;

    if (this.ctx) {
      const buf = this.ctx.createBuffer(1, trimmed.length, captured.sampleRate);
      buf.copyToChannel(new Float32Array(trimmed), 0);
      this.parrotMixer.setClipBuffer(clipId, buf, filename);
    }

    const result: ParrotCaptureResult = {
      clipId,
      filename,
      audioBlob,
      durationSec,
      isQuickClip: true,
    };

    this.snapshot = { ...this.snapshot, parrotIssue: null };
    this.emitSnapshot();

    if (emitOutcomeEvent) {
      this.emitRecordingComplete('sillyParrot', {
        kind: 'parrotAudio',
        ...result,
      });
    }

    if (shouldResume) {
      void this.startTransport();
    }

    return result;
  }

  cancelParrotRecording(options?: { resumePlayback?: boolean }): void {
    const allowResume = options?.resumePlayback ?? true;
    if (!this.snapshot.isRecordingParrot) {
      this.resumeAfterQuickParrot = false;
      return;
    }
    if (this.snapshot.parrotRecordingMode === 'sync') {
      if (!allowResume) {
        this.wasPlayingBeforePass = false;
      }
      this.cancelRecording();
      return;
    }

    this.parrotQuickToken += 1;
    this.micCapture.cancel();
    const shouldResume = allowResume && this.resumeAfterQuickParrot;
    this.resumeAfterQuickParrot = false;
    this.snapshot = {
      ...this.snapshot,
      isRecordingParrot: false,
      parrotRecordingMode: null,
      isWaitingForMicPermission: false,
      micInputLevel: 0,
      activeWaveform: Array.from({ length: MIC_WAVEFORM_BARS }, () => 0),
    };
    this.syncAudioSessionMode();
    this.emitSnapshot();
    if (shouldResume) void this.startTransport();
  }

  async setParrotClipAudio(
    clipId: string,
    audioData: Blob | ArrayBuffer | AudioBuffer
  ): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) {
      this.pendingParrotAudio.set(clipId, audioData);
      return;
    }
    const decoded = await decodeWavOrAudio(ctx, audioData);
    const matchingClip = this.project.parrotClips.find(
      (c) => c.id === clipId || c.filename === clipId
    );
    this.parrotMixer.setClipBuffer(clipId, decoded, matchingClip?.filename);
  }

  removeParrotClipAudio(clipId: string): void {
    this.pendingParrotAudio.delete(clipId);
    this.parrotMixer.removeClipBuffer(clipId);
  }

  previewParrotClip(clipId: string, fx?: ParrotVoiceFX): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.synth) return;
    const clip = this.project.parrotClips.find(
      (c) => c.id === clipId || c.filename === clipId
    );
    const resolvedFx = fx ?? clip?.fx ?? 'normal';
    this.parrotMixer.previewClip(
      ctx,
      this.synth.getMemberBus('sillyParrot'),
      clipId,
      resolvedFx,
      clip?.filename
    );
  }

  stopParrotPreview(): void {
    this.parrotMixer.stopPreview();
  }

  // MARK: - Offline WAV Song Bounce

  async bounceSongToWav(
    project: SongProject,
    options?: BounceWavOptions
  ): Promise<Blob> {
    return bounceSongToWav(project, options, {
      getLoadedCustomSample: () => this.synth?.getCustomSampleSlot() ?? null,
      getLoadedParrotBuffer: (clip) =>
        this.parrotMixer.getClipBuffer(clip.id, clip.filename),
    });
  }

  // MARK: - Acoustic Mic Pitch Listener

  async startMicPitchListener(
    onPitch: (event: MicPitchEvent) => void,
    onStatusChange?: (status: MicPitchStatus, message?: string) => void
  ): Promise<void> {
    await this.unlock();
    const ctx = this.ensureContext();
    this.iosAudioRoute.setSessionMode('play-and-record');
    await this.pitchListener.start(ctx, onPitch, onStatusChange);
    this.syncAudioSessionMode();
  }

  stopMicPitchListener(): void {
    this.pitchListener.stop();
    this.syncAudioSessionMode();
  }

  // MARK: - Lookahead 4-Bar Web Audio Scheduler

  private beginScheduler(withCountIn: boolean): void {
    this.stopScheduler();
    this.parrotMixer.stopAllScheduled();
    this.releaseScheduledVoices();

    const now = this.nowSec();
    const beatSec = this.beatDurationSec();
    const startLeadSec = this.ctx ? 0.025 : 0;

    // loopOriginSec is the exact clock instant of beat 0 (bar 1 downbeat)
    this.loopOriginSec = withCountIn
      ? now + startLeadSec + COUNT_IN_BEATS * beatSec
      : now + startLeadSec;

    const initialTimelineBeat = withCountIn ? -COUNT_IN_BEATS : 0;
    // Start slightly behind initialTimelineBeat so beat -4 or beat 0 schedules immediately
    this.scheduledUpToBeat = initialTimelineBeat - 0.0001;
    this.lastEmittedBeatInt = -999;
    this.lastEmittedStep = -1;
    this.lastEmittedCountIn = withCountIn ? 1 : null;

    this.snapshot = {
      ...this.snapshot,
      isPlaying: true,
      currentBeat: 0,
      currentBar: 0,
      currentStep: 0,
      countInBeat: withCountIn ? 1 : null,
    };

    // Prime the very first lookahead window immediately
    this.schedulerTick();
    this.schedulerTimer = setInterval(
      () => this.schedulerTick(),
      SCHEDULER_INTERVAL_MS
    );
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private releaseScheduledVoices(): void {
    const t = this.ctx?.currentTime;
    for (const voice of this.scheduledVoices) {
      voice.steal(t);
    }
    this.scheduledVoices.clear();
  }

  private schedulerTick(): void {
    if (!this.snapshot.isPlaying) return;

    const now = this.nowSec();
    const bpm = this.activeBpm();
    const beatSec = this.beatDurationSec(bpm);
    const loopSec = TOTAL_LOOP_BEATS * beatSec;

    const currentTimeline = (now - this.loopOriginSec) / beatSec;

    // 1. Handle Silly Parrot 4-bar sync recording start/finish milestones
    if (this.snapshot.recordingMember === 'sillyParrot' && this.parrotSyncArmed) {
      if (!this.parrotSyncStarted && currentTimeline >= 0) {
        this.parrotSyncStarted = true;
        this.micCapture.markSyncStart();
      }
      if (this.parrotSyncStarted && currentTimeline >= TOTAL_LOOP_BEATS) {
        this.finishSyncParrotPass();
      }
    }

    // 2. Auto-commit instrument 4-bar recording pass at beat 16
    if (this.passRecorder && currentTimeline >= TOTAL_LOOP_BEATS) {
      this.passRecorder.finalizeAt(TOTAL_LOOP_BEATS);
      this.commitInstrumentPass();
    }

    // 3. Schedule audio events inside the lookahead window `(scheduledUpToBeat, horizonBeat]`
    // While a 4-bar recording pass is active, stop lookahead right before beat 16 so the
    // post-commit loop (or Section B downbeat in A→B chain mode) schedules cleanly after commit.
    const rawHorizonBeat =
      (now + SCHEDULER_LOOKAHEAD_SEC - this.loopOriginSec) / beatSec;
    const horizonBeat = this.passRecorder
      ? Math.min(rawHorizonBeat, TOTAL_LOOP_BEATS - 0.0001)
      : rawHorizonBeat;
    if (horizonBeat > this.scheduledUpToBeat) {
      this.scheduleWindow(this.scheduledUpToBeat, horizonBeat, beatSec, loopSec);
      this.scheduledUpToBeat = horizonBeat;
    }

    // 4. Update live playhead telemetry (beat, bar, 8-step drum index, count-in)
    if (currentTimeline < 0) {
      const countIn = Math.min(
        COUNT_IN_BEATS,
        Math.max(1, Math.floor(currentTimeline + COUNT_IN_BEATS) + 1)
      );
      if (countIn !== this.lastEmittedCountIn) {
        this.lastEmittedCountIn = countIn;
        this.snapshot = {
          ...this.snapshot,
          currentBeat: 0,
          currentBar: 0,
          currentStep: 0,
          countInBeat: countIn,
        };
        this.emitSnapshot();
      }
    } else {
      const beat = wrappedBeat(currentTimeline);
      const bar = Math.min(3, Math.floor(beat / BEATS_PER_BAR));
      const drumRes = getDrumResolution(this.project);
      const step =
        drumRes === 16
          ? Math.floor(beat * 4) % DRUM_STEP_COUNT_16
          : Math.floor(beat * 2) % DRUM_STEP_COUNT;
      const beatQuarter = Math.floor(beat * 4); // ~16th-note UI refresh cadence
      const loopIdx = Math.max(0, Math.floor(currentTimeline / TOTAL_LOOP_BEATS));
      const activeSection: SongSectionId =
        this.project.sectionPlayback === 'chainAB' &&
        hasSectionBContent(this.project) &&
        this.snapshot.recordingMember === null
          ? loopIdx % 2 === 0
            ? 'A'
            : 'B'
          : this.project.activeSection === 'B'
            ? 'B'
            : 'A';

      const countInJustCleared = this.lastEmittedCountIn !== null;
      if (countInJustCleared) {
        this.lastEmittedCountIn = null;
      }

      if (
        countInJustCleared ||
        step !== this.lastEmittedStep ||
        beatQuarter !== this.lastEmittedBeatInt ||
        activeSection !== this.snapshot.activePlaybackSection
      ) {
        this.lastEmittedStep = step;
        this.lastEmittedBeatInt = beatQuarter;
        this.snapshot = {
          ...this.snapshot,
          currentBeat: beat,
          currentBar: bar,
          currentStep: step,
          countInBeat: null,
          activePlaybackSection: activeSection,
        };
        this.emitBeat(beat, bar, step);
        this.emitSnapshot();
      }
    }
  }

  private scheduleWindow(
    fromBeat: number,
    toBeat: number,
    beatSec: number,
    loopSec: number
  ): void {
    const ctx = this.ctx;
    const synth = this.synth;
    if (!ctx || !synth) return;

    const beatToTime = (timelineBeat: number) =>
      this.loopOriginSec + timelineBeat * beatSec;

    // A. Count-in clicks on beats -4, -3, -2, -1
    if (fromBeat < 0) {
      for (let b = -COUNT_IN_BEATS; b < 0; b++) {
        if (b > fromBeat && b <= toBeat) {
          synth.playCountInClick(b + COUNT_IN_BEATS, beatToTime(b));
        }
      }
    }

    if (toBeat < 0) return;

    const clampedFrom = Math.max(fromBeat, -0.0001);
    const firstLoop = Math.max(0, Math.floor(Math.max(0, clampedFrom) / TOTAL_LOOP_BEATS));
    const lastLoop = Math.floor(toBeat / TOTAL_LOOP_BEATS);

    const drumsAudible = isMemberAudible(this.project, 'dinoDrummer');
    const bassAudible = isMemberAudible(this.project, 'bassBear');
    const synthAudible = isMemberAudible(this.project, 'synthUnicorn');
    const parrotAudible =
      isMemberAudible(this.project, 'sillyParrot') &&
      this.snapshot.recordingMember !== 'sillyParrot';

    const bassPatch = bassPatchForVibe(this.project.vibe);
    const drumRes = getDrumResolution(this.project);
    const swing = getSwingAmount(this.project);
    const useChainAB =
      this.project.sectionPlayback === 'chainAB' &&
      hasSectionBContent(this.project) &&
      this.snapshot.recordingMember === null;
    const defaultSectionId: SongSectionId =
      this.project.activeSection === 'B' ? 'B' : 'A';
    const parrotClips = parrotAudible
      ? this.project.parrotClips.filter((c) => !c.isMuted)
      : [];

    for (let loopIdx = firstLoop; loopIdx <= lastLoop; loopIdx++) {
      const loopOffset = loopIdx * TOTAL_LOOP_BEATS;
      const sectionId: SongSectionId = useChainAB
        ? loopIdx % 2 === 0
          ? 'A'
          : 'B'
        : defaultSectionId;
      const sectionData = getSectionData(this.project, sectionId);
      const bassNotes = bassAudible
        ? audibleNotesInSection(sectionData, 'bassBear')
        : [];
      const synthNotes = synthAudible
        ? audibleNotesInSection(sectionData, 'synthUnicorn')
        : [];

      // A2. Optional Pro Jam metronome click on each beat (0..15)
      if (this.project.metronomeEnabled) {
        for (let b = 0; b < TOTAL_LOOP_BEATS; b++) {
          const eventBeat = loopOffset + b;
          if (eventBeat <= clampedFrom || eventBeat > toBeat) continue;
          synth.playCountInClick(b % BEATS_PER_BAR, beatToTime(eventBeat));
        }
      }

      // B. Drums: 32 eighth-note steps (8/bar) OR 64 sixteenth-note steps (16/bar) with musical Swing
      if (drumsAudible) {
        const stepsPerBar = drumRes === 16 ? DRUM_STEP_COUNT_16 : DRUM_STEP_COUNT;
        const stepBeats = drumRes === 16 ? 0.25 : 0.5;
        const totalSteps = stepsPerBar * 4;
        const pattern =
          drumRes === 16
            ? (sectionData.drumPattern16 ?? expandDrum8To16(sectionData.drumPattern))
            : sectionData.drumPattern;
        for (let stepIdx = 0; stepIdx < totalSteps; stepIdx++) {
          const eventBeat = loopOffset + stepIdx * stepBeats;
          if (eventBeat <= clampedFrom || eventBeat > toBeat) continue;
          const gridStep = stepIdx % stepsPerBar;
          const swingOffsetSec =
            swing > 0 && gridStep % 2 === 1 ? swing * stepBeats * beatSec * 0.55 : 0;
          const time = beatToTime(eventBeat) + swingOffsetSec;
          const velocityIndex = drumRes === 16 ? Math.floor(gridStep / 2) : gridStep;
          const ghostScale = drumRes === 16 && gridStep % 2 === 1 ? 0.84 : 1.0;
          for (const lane of ALL_DRUM_LANES) {
            if (pattern[lane][gridStep]) {
              synth.playDrum(
                lane,
                this.project.vibe,
                Math.round(drumGrooveVelocity(lane, velocityIndex) * ghostScale),
                time
              );
            }
          }
        }
      }

      // C. Bass Bear notes
      for (const note of bassNotes) {
        if (note.velocity <= 0) continue;
        const eventBeat = loopOffset + wrappedBeat(note.startBeat);
        if (eventBeat <= clampedFrom || eventBeat > toBeat) continue;
        const durSec = Math.max(0.0625, note.durationBeats) * beatSec;
        const handle = synth.scheduleNote(
          bassPatch,
          note.midiNote,
          note.velocity,
          beatToTime(eventBeat),
          durSec
        );
        this.trackScheduledVoice(handle, beatToTime(eventBeat) + durSec + 0.5);
      }

      // D. Synth Unicorn notes (preserving each note's instrumentVoice)
      for (const note of synthNotes) {
        if (note.velocity <= 0) continue;
        const eventBeat = loopOffset + wrappedBeat(note.startBeat);
        if (eventBeat <= clampedFrom || eventBeat > toBeat) continue;
        const durSec = Math.max(0.0625, note.durationBeats) * beatSec;
        const patch = melodicPatchForSynthVoice(note.instrumentVoice);
        const handle = synth.scheduleNote(
          patch,
          note.midiNote,
          note.velocity,
          beatToTime(eventBeat),
          durSec
        );
        this.trackScheduledVoice(handle, beatToTime(eventBeat) + durSec + 0.6);
      }

      // E. Silly Parrot clips
      for (const clip of parrotClips) {
        const triggerBeats = getParrotTriggerBeats(clip);
        for (const trigBeat of triggerBeats) {
          const eventBeat = loopOffset + trigBeat;
          if (eventBeat <= clampedFrom || eventBeat > toBeat) continue;
          this.parrotMixer.scheduleLiveClip(
            ctx,
            synth.getMemberBus('sillyParrot'),
            clip,
            beatToTime(eventBeat),
            loopSec
          );
        }
      }
    }
  }

  private trackScheduledVoice(handle: ActiveVoiceHandle, endTimeSec: number): void {
    this.scheduledVoices.add(handle);
    const delayMs = Math.max(
      100,
      Math.round((endTimeSec - this.nowSec()) * 1000)
    );
    setTimeout(() => {
      this.scheduledVoices.delete(handle);
    }, delayMs);
  }

  // MARK: - Telemetry & Subscriptions

  getState(): AudioEngineSnapshot {
    return {
      ...this.snapshot,
      activeWaveform: [...this.snapshot.activeWaveform],
    };
  }

  subscribe(listener: (snapshot: AudioEngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onBeat(
    listener: (beat: number, bar: number, step: number) => void
  ): () => void {
    this.beatListeners.add(listener);
    return () => {
      this.beatListeners.delete(listener);
    };
  }

  onLevel(
    listener: (micInputLevel: number, waveform: number[]) => void
  ): () => void {
    this.levelListeners.add(listener);
    return () => {
      this.levelListeners.delete(listener);
    };
  }

  onRecordingComplete(
    listener: (member: BandMember, outcome: RecordingOutcome) => void
  ): () => void {
    this.recordingListeners.add(listener);
    return () => {
      this.recordingListeners.delete(listener);
    };
  }

  private emitSnapshot(): void {
    const copy: AudioEngineSnapshot = {
      ...this.snapshot,
      activeWaveform: [...this.snapshot.activeWaveform],
    };
    this.listeners.forEach((fn) => fn(copy));
  }

  private emitBeat(beat: number, bar: number, step: number): void {
    this.beatListeners.forEach((fn) => fn(beat, bar, step));
  }

  private emitLevel(level: number, waveform: number[]): void {
    const copy = [...waveform];
    this.levelListeners.forEach((fn) => fn(level, copy));
  }

  private emitRecordingComplete(
    member: BandMember,
    outcome: RecordingOutcome
  ): void {
    this.recordingListeners.forEach((fn) => fn(member, outcome));
  }

  dispose(): void {
    this.stopTransport();
    this.micCapture.cancel();
    this.pitchListener.stop();
    this.parrotMixer.clear();
    this.assets.dispose();
    this.iosAudioRoute.dispose();
    this.listeners.clear();
    this.beatListeners.clear();
    this.levelListeners.clear();
    this.recordingListeners.clear();

    if (this.ctx) {
      const ctx = this.ctx;
      ctx.onstatechange = null;
      this.ctx = null;
      this.synth = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    }
  }
}
