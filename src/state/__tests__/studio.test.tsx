import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import {
  INITIAL_AUDIO_ENGINE_SNAPSHOT,
  type AudioEngineSnapshot,
  type IStudioAudioEngine,
} from '../../core/audioContract';
import { createNoteEvent, MAX_PARROT_CLIPS } from '../../core/models';
import { clearDraftProject } from '../../core/storage';
import type { BandMember, FreePlayLayer, RecordingOutcome } from '../../core/types';
import {
  computeAutoTrimBounds,
  decodeAudioBlobToMono,
  detectPitchSimple,
  encodeMonoWavBlob,
  extractWaveformBars,
  sliceAndEncodeWav,
} from '../sampleHelpers';
import { StudioProvider, useStudio } from '../StudioContext';

function createMockStudioEngine() {
  let snapshot: AudioEngineSnapshot = {
    ...INITIAL_AUDIO_ENGINE_SNAPSHOT,
    activeWaveform: [...INITIAL_AUDIO_ENGINE_SNAPSHOT.activeWaveform],
  };

  const stateListeners = new Set<(snap: AudioEngineSnapshot) => void>();
  const recListeners = new Set<
    (member: BandMember, outcome: RecordingOutcome) => void
  >();
  const callOrder: string[] = [];

  const emitSnapshot = (patch: Partial<AudioEngineSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of stateListeners) {
      listener(snapshot);
    }
  };

  const emitRecordingComplete = (
    member: BandMember,
    outcome: RecordingOutcome
  ) => {
    for (const listener of recListeners) {
      listener(member, outcome);
    }
  };

  const engine: IStudioAudioEngine = {
    unlock: vi.fn(async () => {
      emitSnapshot({ isUnlocked: true });
    }),
    getAudioContextState: vi.fn(() => 'running' as const),
    playDrum: vi.fn(),
    noteOn: vi.fn(),
    noteOff: vi.fn(),
    setProject: vi.fn(),
    startTransport: vi.fn(async () => {
      callOrder.push('startTransport');
      emitSnapshot({ isPlaying: true });
    }),
    stopTransport: vi.fn(() => {
      callOrder.push('stopTransport');
      emitSnapshot({
        isPlaying: false,
        recordingMember: null,
        countInBeat: null,
      });
    }),
    setBpm: vi.fn(),
    setVibe: vi.fn(),
    triggerSfx: vi.fn(),
    triggerCallout: vi.fn(),
    startFourBarRecording: vi.fn(async (member: BandMember) => {
      callOrder.push(`startFourBarRecording:${member}`);
      emitSnapshot({
        isPlaying: true,
        recordingMember: member,
        countInBeat: null,
        recordingNoteCount: 2,
      });
    }),
    finishRecordingEarly: vi.fn(() => {
      callOrder.push('finishRecordingEarly');
      const member = snapshot.recordingMember;
      if (member === 'bassBear') {
        emitSnapshot({ recordingMember: null, countInBeat: null });
        emitRecordingComplete('bassBear', {
          kind: 'melodicNotes',
          notes: [
            createNoteEvent({
              id: 'rec-note-1',
              midiNote: 36,
              startBeat: 0,
              durationBeats: 1,
              instrumentVoice: 'funkyPiano',
            }),
            createNoteEvent({
              id: 'rec-note-2',
              midiNote: 43,
              startBeat: 2,
              durationBeats: 1,
              instrumentVoice: 'funkyPiano',
            }),
          ],
          recordedNoteCount: 2,
        });
      }
    }),
    cancelRecording: vi.fn(() => {
      callOrder.push('cancelRecording');
      emitSnapshot({ recordingMember: null, countInBeat: null });
    }),
    startCustomSampleRecording: vi.fn(async () => {
      callOrder.push('startCustomSampleRecording');
      emitSnapshot({
        isSamplingCustomSound: true,
        isWaitingForMicPermission: false,
      });
    }),
    stopCustomSampleRecording: vi.fn(async () => {
      emitSnapshot({ isSamplingCustomSound: false });
      return null;
    }),
    cancelCustomSampleRecording: vi.fn(() => {
      callOrder.push('cancelCustomSampleRecording');
      emitSnapshot({
        isSamplingCustomSound: false,
        isWaitingForMicPermission: false,
      });
    }),
    loadCustomSampleBuffer: vi.fn(async () => {}),
    clearCustomSample: vi.fn(),
    previewSampleRange: vi.fn(async () => {}),
    stopSamplePreview: vi.fn(),
    startParrotRecording: vi.fn(async () => {
      emitSnapshot({
        isRecordingParrot: true,
        parrotRecordingMode: 'quick',
      });
    }),
    stopParrotRecording: vi.fn(async () => {
      emitSnapshot({ isRecordingParrot: false, parrotRecordingMode: null });
      return null;
    }),
    cancelParrotRecording: vi.fn(() => {
      callOrder.push('cancelParrotRecording');
      emitSnapshot({ isRecordingParrot: false, parrotRecordingMode: null });
    }),
    setParrotClipAudio: vi.fn(async () => {}),
    removeParrotClipAudio: vi.fn(),
    previewParrotClip: vi.fn(),
    stopParrotPreview: vi.fn(),
    bounceSongToWav: vi.fn(async () => new Blob([], { type: 'audio/wav' })),
    startMicPitchListener: vi.fn(async () => {}),
    stopMicPitchListener: vi.fn(),
    getState: () => snapshot,
    subscribe: (listener) => {
      stateListeners.add(listener);
      listener(snapshot);
      return () => stateListeners.delete(listener);
    },
    onBeat: () => () => {},
    onLevel: () => () => {},
    onRecordingComplete: (listener) => {
      recListeners.add(listener);
      return () => recListeners.delete(listener);
    },
    dispose: vi.fn(),
  };

  return { engine, callOrder, emitSnapshot, emitRecordingComplete };
}

beforeEach(async () => {
  await clearDraftProject();
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.clear();
  }
});

describe('sampleHelpers pure WAV & waveform utilities', () => {
  it('encodes and decodes mono WAV, auto-trims silence, extracts 72 bars, and detects A4 pitch', async () => {
    const sampleRate = 22050;
    const totalFrames = sampleRate * 2; // 2.0 seconds
    const samples = new Float32Array(totalFrames);

    // Put a clean 440 Hz sine wave between 0.5s and 1.3s
    const startFrame = Math.floor(0.5 * sampleRate);
    const endFrame = Math.floor(1.3 * sampleRate);
    for (let i = startFrame; i < endFrame; i++) {
      samples[i] = 0.6 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const blob = encodeMonoWavBlob(samples, sampleRate);
    const decoded = await decodeAudioBlobToMono(blob);
    expect(decoded).not.toBeNull();
    expect(decoded!.sampleRate).toBe(sampleRate);
    expect(decoded!.durationSec).toBeCloseTo(2.0, 2);

    const bars = extractWaveformBars(decoded!.samples, 72);
    expect(bars).toHaveLength(72);
    expect(bars.every((v) => v >= 0 && v <= 1)).toBe(true);

    const bounds = computeAutoTrimBounds(decoded!.samples, sampleRate);
    expect(bounds.startSec).toBeGreaterThan(0.4);
    expect(bounds.startSec).toBeLessThan(0.55);
    expect(bounds.endSec).toBeGreaterThan(1.25);
    expect(bounds.endSec).toBeLessThan(1.42);

    const pitch = detectPitchSimple(decoded!.samples, sampleRate);
    expect(pitch.rootMidiNote).toBe(69); // A4

    const sliced = sliceAndEncodeWav(
      decoded!.samples,
      sampleRate,
      bounds.startSec,
      bounds.endSec
    );
    expect(sliced.durationSec).toBeGreaterThan(0.7);
    expect(sliced.durationSec).toBeLessThan(1.0);
    expect(sliced.rootMidiNote).toBe(69);
    expect(sliced.blob.type).toBe('audio/wav');
  });
});

describe('Little Jam Studio UI integration', () => {
  it('renders Stage, progressive disclosure decks, help & sound check, modals, Escape close, and vibe toggle', async () => {
    await act(async () => {
      render(<App />);
    });

    // Top transport bar & 4 bandmates onstage
    expect(screen.getByRole('button', { name: /Play loop/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Slower/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Faster/i })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Select Dino Drummer/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Select Bass Bear/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Select Synth Unicorn/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Select Silly Parrot/i })
    ).toBeTruthy();

    // Open Quick Help & Sound Check modal and close via Escape
    fireEvent.click(
      screen.getByRole('button', { name: /Help and sound check/i })
    );
    expect(
      screen.getByRole('dialog', { name: /Help and Sound Check/i })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Test Sound/i })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: /Help and Sound Check/i })
    ).toBeNull();

    // Switch to Synth Unicorn & select My Sound to verify progressive disclosure
    fireEvent.click(
      screen.getByRole('button', { name: /Select Synth Unicorn/i })
    );
    expect(screen.getByText(/Magic Chords/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /My Sound/i }));
    const samplerBar = screen.getByRole('region', {
      name: /My Sound Sampler/i,
    });
    expect(
      within(samplerBar).getByRole('button', { name: /Record My Sound/i })
    ).toBeTruthy();
    // Loop and Trim Sound stay hidden until a sample exists
    expect(
      within(samplerBar).queryByRole('button', { name: /Trim Sound/i })
    ).toBeNull();
    expect(
      within(samplerBar).queryByRole('button', { name: /Loop/i })
    ).toBeNull();

    // Tapping a key with empty My Sound shows a gentle hint toast
    fireEvent.pointerDown(
      screen.getAllByRole('button', { name: /^Play C$/i })[0]
    );
    expect(screen.getByText(/Tap 'Record My Sound' above first/i)).toBeTruthy();

    // Open Track Editor from Synth Unicorn and verify kid-friendly labels
    fireEvent.click(
      screen.getByRole('button', { name: /Edit Synth Unicorn track/i })
    );
    const editorDialog = screen.getByRole('dialog', { name: /Track Editor/i });
    expect(within(editorDialog).getByText(/Parts \(1\)/i)).toBeTruthy();
    expect(
      within(editorDialog).getByRole('button', { name: /Snap to Beat/i })
    ).toBeTruthy();
    fireEvent.click(within(editorDialog).getByRole('button', { name: 'Done' }));

    // Switch to Silly Parrot & verify empty booth progressive disclosure
    fireEvent.click(
      screen.getByRole('button', { name: /Select Silly Parrot/i })
    );
    expect(
      screen.getByRole('button', { name: /Say Something!/i })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sing Along/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Every Bar/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Test Voice/i })).toBeNull();

    // Open Songs Library modal & verify 4 curated starters
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Songs/i }));
    });
    const songsDialog = screen.getByRole('dialog', {
      name: /Songs and Starters/i,
    });
    expect(within(songsDialog).getByText('Dino Stomp')).toBeTruthy();
    expect(within(songsDialog).getByText('Space Funk')).toBeTruthy();
    expect(within(songsDialog).getByText('Unicorn Pop')).toBeTruthy();
    expect(within(songsDialog).getByText('Cozy Marimba')).toBeTruthy();
    fireEvent.click(within(songsDialog).getByRole('button', { name: 'Done' }));

    // Open Save & Share modal (shows honest memory-storage notice in jsdom & sound tip)
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    const saveDialog = screen.getByRole('dialog', {
      name: /Save and Export Song/i,
    });
    expect(
      within(saveDialog).getByText(/Temporary session only/i)
    ).toBeTruthy();
    expect(
      within(saveDialog).getByRole('button', {
        name: /Download \/ Share Song/i,
      })
    ).toBeTruthy();
    expect(within(saveDialog).getByText(/No sound\?/i)).toBeTruthy();
    fireEvent.click(within(saveDialog).getByRole('button', { name: 'Done' }));

    // Switch vibe to Cozy Craft
    fireEvent.click(screen.getByRole('button', { name: /Cozy/i }));
    expect(document.querySelector('[data-vibe="cozyCraft"]')).toBeTruthy();
  });

  it('commits a recorded take instead of discarding it when top-bar Stop is pressed', async () => {
    const { engine, callOrder } = createMockStudioEngine();
    await act(async () => {
      render(<App audioEngine={engine} />);
    });

    // Select Bass Bear and start 4-bar recording
    fireEvent.click(screen.getByRole('button', { name: /Select Bass Bear/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Add a Part/i }));
    });

    // Big top-bar Stop should commit notes BEFORE stopping transport
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Stop playback/i }));
    });

    expect(engine.finishRecordingEarly).toHaveBeenCalledTimes(1);
    expect(engine.stopTransport).toHaveBeenCalledTimes(1);
    expect(callOrder.indexOf('finishRecordingEarly')).toBeLessThan(
      callOrder.indexOf('stopTransport')
    );
    expect(screen.getByText(/Added 2 notes!/i)).toBeTruthy();
  });

  it('cancels active custom sample recording when switching tabs so the mic is released', async () => {
    const { engine } = createMockStudioEngine();
    await act(async () => {
      render(<App audioEngine={engine} />);
    });

    // Open Synth Unicorn -> My Sound and start recording a custom sample
    fireEvent.click(
      screen.getByRole('button', { name: /Select Synth Unicorn/i })
    );
    fireEvent.click(screen.getByRole('radio', { name: /My Sound/i }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Record My Sound/i })
      );
    });

    expect(engine.startCustomSampleRecording).toHaveBeenCalledTimes(1);

    // Switch tab to Practice -> must cancel custom sample recording immediately
    fireEvent.click(screen.getByRole('button', { name: /Practice/i }));
    expect(engine.cancelCustomSampleRecording).toHaveBeenCalledTimes(1);
  });

  it('preserves multiple separate layer voices in handleSendFreePlayLayersToStudio and rejects all-muted sends', async () => {
    const { engine } = createMockStudioEngine();
    let ctxRef!: ReturnType<typeof useStudio>;

    function Harness() {
      ctxRef = useStudio();
      return null;
    }

    await act(async () => {
      render(
        <StudioProvider audioEngine={engine}>
          <Harness />
        </StudioProvider>
      );
    });

    const initialSynthLayers = ctxRef.project.synthLayers.length;
    const initialBassLayers = ctxRef.project.bassLayers.length;

    // 1. All-muted layers should show a friendly toast and add nothing
    const mutedOnly: FreePlayLayer[] = [
      {
        id: 'fp-muted',
        name: 'Muted Piano',
        shortLabel: 'Piano',
        emoji: '🎹',
        colorHex: '#FF5E7E',
        member: 'synthUnicorn',
        voice: 'funkyPiano',
        notes: [
          createNoteEvent({
            midiNote: 60,
            startBeat: 0,
            durationBeats: 0.5,
            instrumentVoice: 'funkyPiano',
          }),
        ],
        isMuted: true,
      },
    ];

    act(() => {
      ctxRef.handleSendFreePlayLayersToStudio(mutedOnly);
    });
    expect(ctxRef.statusToast?.message).toMatch(/Unmute at least one layer/i);
    expect(ctxRef.project.synthLayers.length).toBe(initialSynthLayers);

    // 2. Audible multi-voice layers should create separate TrackLayers preserving each voice & member
    const mixedLayers: FreePlayLayer[] = [
      {
        id: 'fp-kalimba',
        name: 'Kalimba Bell 1',
        shortLabel: 'Kalimba',
        emoji: '🔔',
        colorHex: '#10B981',
        member: 'synthUnicorn',
        voice: 'kalimbaBell',
        notes: [
          createNoteEvent({
            midiNote: 64,
            startBeat: 0,
            durationBeats: 0.5,
            instrumentVoice: 'kalimbaBell',
          }),
          createNoteEvent({
            midiNote: 67,
            startBeat: 1,
            durationBeats: 0.5,
            instrumentVoice: 'kalimbaBell',
          }),
        ],
        isMuted: false,
      },
      {
        id: 'fp-space',
        name: 'Space Synth 2',
        shortLabel: 'Space',
        emoji: '🚀',
        colorHex: '#0EA5E9',
        member: 'synthUnicorn',
        voice: 'spaceSynth',
        notes: [
          createNoteEvent({
            midiNote: 72,
            startBeat: 2,
            durationBeats: 1,
            instrumentVoice: 'spaceSynth',
          }),
        ],
        isMuted: false,
      },
      mutedOnly[0],
      {
        id: 'fp-bass',
        name: 'Bass Bear 3',
        shortLabel: 'Bass',
        emoji: '🐻',
        colorHex: '#F59E0B',
        member: 'bassBear',
        voice: 'funkyPiano',
        notes: [
          createNoteEvent({
            midiNote: 36,
            startBeat: 0,
            durationBeats: 1,
            instrumentVoice: 'funkyPiano',
          }),
        ],
        isMuted: false,
      },
    ];

    act(() => {
      ctxRef.handleSendFreePlayLayersToStudio(mixedLayers);
    });

    expect(ctxRef.project.synthLayers.length).toBe(initialSynthLayers + 2);
    expect(ctxRef.project.bassLayers.length).toBe(initialBassLayers + 1);
    const addedSynth = ctxRef.project.synthLayers.slice(initialSynthLayers);
    expect(addedSynth.map((l) => l.voice)).toEqual([
      'kalimbaBell',
      'spaceSynth',
    ]);
    expect(addedSynth.map((l) => l.name)).toEqual([
      'Kalimba Bell 1',
      'Space Synth 2',
    ]);
    expect(ctxRef.statusToast?.message).toBe('🎸 Sent 3 layers to Band Studio!');

    // Single undo on synthUnicorn should cleanly revert BOTH sent synth layers
    act(() => {
      ctxRef.undoMember('synthUnicorn');
    });
    expect(ctxRef.project.synthLayers.length).toBe(initialSynthLayers);
  });

  it('shows a "Bring it back" toast that restores a replaced song', async () => {
    const { engine } = createMockStudioEngine();
    await act(async () => {
      render(<App audioEngine={engine} />);
    });

    // Default loaded song is Dino Stomp
    expect(screen.getByText('Dino Stomp')).toBeTruthy();

    // Replace with Space Funk via Songs modal
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Songs/i }));
    });
    const songsDialog = screen.getByRole('dialog', {
      name: /Songs and Starters/i,
    });
    fireEvent.click(within(songsDialog).getByText('Space Funk'));

    // Stage now displays Space Funk and toast offers "↩ Bring it back"
    expect(screen.getByText('Space Funk')).toBeTruthy();
    const bringBackBtn = screen.getByRole('button', {
      name: /Bring it back/i,
    });
    await act(async () => {
      fireEvent.click(bringBackBtn);
    });

    // Dino Stomp is restored cleanly!
    expect(screen.getByText('Dino Stomp')).toBeTruthy();
  });

  it('auto-unmutes muted members on Record, blocks full 6/6 Parrot sync rec, and shows count-in 4 then beat-0 GO!', async () => {
    const { engine, emitSnapshot } = createMockStudioEngine();
    let ctxRef!: ReturnType<typeof useStudio>;

    function Harness() {
      ctxRef = useStudio();
      return null;
    }

    await act(async () => {
      render(<App audioEngine={engine} />);
    });

    const stage = screen.getByRole('region', { name: /Little Jam Stage/i });

    // Verify count-in shows "4" on beat 4 (never "GO!") and flashes "GO!" when 4 -> null while recording
    act(() => {
      emitSnapshot({
        isPlaying: true,
        recordingMember: 'dinoDrummer',
        countInBeat: 4,
      });
    });
    expect(within(stage).getByText('4')).toBeTruthy();
    expect(within(stage).queryByText('GO!')).toBeNull();

    act(() => {
      emitSnapshot({
        isPlaying: true,
        recordingMember: 'dinoDrummer',
        countInBeat: null,
      });
    });
    expect(within(stage).getByText('GO!')).toBeTruthy();

    // Separate provider harness for auto-unmute + full 6/6 Parrot block + Space button focus guard
    const mock2 = createMockStudioEngine();
    await act(async () => {
      render(
        <StudioProvider audioEngine={mock2.engine}>
          <Harness />
        </StudioProvider>
      );
    });

    // Mute Bass Bear, then trigger 4-bar Record -> must auto-unmute Bass Bear
    act(() => {
      ctxRef.toggleMuteMember('bassBear');
    });
    expect(ctxRef.project.mutedMembers).toContain('bassBear');
    act(() => {
      ctxRef.triggerFourBarRecord('bassBear');
    });
    expect(ctxRef.project.mutedMembers).not.toContain('bassBear');
    expect(mock2.engine.startFourBarRecording).toHaveBeenCalledWith('bassBear');

    // Fill Parrot to 6/6 clips -> Sing Along must block BEFORE count-in
    const fullClips = Array.from({ length: MAX_PARROT_CLIPS }, (_, idx) => ({
      id: `clip-${idx}`,
      name: `Clip ${idx + 1}`,
      filename: `parrot-${idx}.wav`,
      startBeat: idx * 2,
      repeatEveryBar: false,
      isQuickClip: true,
      fx: 'normal' as const,
      isMuted: false,
      durationSec: 1,
    }));
    act(() => {
      ctxRef.setProjectDirect({
        ...ctxRef.project,
        parrotClips: fullClips,
        selectedParrotClipID: fullClips[0].id,
      });
    });
    (mock2.engine.startFourBarRecording as ReturnType<typeof vi.fn>).mockClear();
    act(() => {
      ctxRef.triggerFourBarRecord('sillyParrot');
    });
    expect(mock2.engine.startFourBarRecording).not.toHaveBeenCalled();
    expect(ctxRef.statusToast?.message).toMatch(/6\/6 voice clips full/i);
  });

  it('supports Pro Jam mode toggle, section-scoped undo, recording commit on section switch, and desktop Scale Lock', async () => {
    const { engine, callOrder, emitRecordingComplete } =
      createMockStudioEngine();
    (engine.finishRecordingEarly as ReturnType<typeof vi.fn>).mockImplementation(
      () => {
        callOrder.push('finishRecordingEarly');
        emitRecordingComplete('bassBear', {
          kind: 'melodicNotes',
          notes: [
            createNoteEvent({
              midiNote: 36,
              startBeat: 0,
              durationBeats: 0.5,
              instrumentVoice: 'funkyPiano',
            }),
          ],
        });
      }
    );

    let ctxRef!: ReturnType<typeof useStudio>;
    function Harness() {
      ctxRef = useStudio();
      return null;
    }

    await act(async () => {
      render(
        <StudioProvider audioEngine={engine}>
          <Harness />
        </StudioProvider>
      );
    });

    // 1. Toggle into Pro Jam mode and verify persistence
    act(() => {
      ctxRef.setStudioTier('pro');
    });
    expect(ctxRef.studioTier).toBe('pro');
    expect(window.localStorage.getItem('little_jam_tier_v1')).toBe('pro');

    // 2. Drum undo restores drumResolution & swingAmount and stays scoped to the active section
    act(() => {
      ctxRef.setSwingAmountAction(0.25);
      ctxRef.applyProDrumPreset(
        {
          kick: Array.from({ length: 16 }, (_, i) => i === 0),
          snare: Array.from({ length: 16 }, (_, i) => i === 4),
          hihat: Array.from({ length: 16 }, () => false),
          clap: Array.from({ length: 16 }, () => false),
        },
        'Test Groove',
        0.4
      );
    });
    expect(ctxRef.project.drumResolution).toBe(16);
    expect(ctxRef.project.swingAmount).toBe(0.4);
    expect(ctxRef.canUndo('dinoDrummer')).toBe(true);

    // Switch to Section B (empty) -> Section A's undo stack must NOT be available in Section B!
    act(() => {
      ctxRef.switchSectionAction('B');
    });
    expect(ctxRef.project.activeSection).toBe('B');
    expect(ctxRef.canUndo('dinoDrummer')).toBe(false);

    // Switch back to Section A -> Section A's drum undo is still intact and restores swingAmount
    act(() => {
      ctxRef.switchSectionAction('A');
    });
    expect(ctxRef.canUndo('dinoDrummer')).toBe(true);
    act(() => {
      ctxRef.undoMember('dinoDrummer');
    });
    expect(ctxRef.project.swingAmount).toBe(0.25);

    // 3. Switching section while recording commits the take to Section A BEFORE switching to Section B
    const bassNotesBeforeA = ctxRef.project.bassNotes.length;
    await act(async () => {
      ctxRef.triggerFourBarRecord('bassBear');
    });
    act(() => {
      ctxRef.switchSectionAction('B');
    });
    expect(engine.finishRecordingEarly).toHaveBeenCalledTimes(1);
    expect(ctxRef.project.activeSection).toBe('B');
    expect(ctxRef.project.sectionA?.bassNotes.length).toBe(
      bassNotesBeforeA + 1
    );

    // 4. Desktop keyboard shortcuts respect Pro Jam Scale Lock
    act(() => {
      ctxRef.setSelectedMember('synthUnicorn');
      ctxRef.setProScale('cMajor');
      ctxRef.setProScaleLock(true);
    });
    (engine.noteOn as ReturnType<typeof vi.fn>).mockClear();
    // KeyW = C#4 (MIDI 61, NOT in C Major) -> must be blocked when Scale Lock is ON
    fireEvent.keyDown(window, { code: 'KeyW' });
    expect(engine.noteOn).not.toHaveBeenCalled();
    // KeyA = C4 (MIDI 60, IN C Major) -> must play cleanly!
    fireEvent.keyDown(window, { code: 'KeyA' });
    expect(engine.noteOn).toHaveBeenCalledWith(
      'synthUnicorn',
      60,
      108,
      undefined
    );
    fireEvent.keyUp(window, { code: 'KeyA' });
  });
});
