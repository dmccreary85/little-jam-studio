import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_AUDIO_ENGINE_SNAPSHOT,
  type AudioEngineSnapshot,
  type IStudioAudioEngine,
} from '../../core/audioContract';
import { dinoStomp } from '../../core/models';
import {
  deleteCustomSamplePreset,
  saveCustomSamplePreset,
} from '../../core/storage';
import type { FreePlayLayer } from '../../core/types';
import { FreePlayView } from './FreePlayView';

interface MockEngineBundle {
  engine: IStudioAudioEngine;
  emitSnapshot: (patch: Partial<AudioEngineSnapshot>) => void;
}

function createMockAudioEngine(): MockEngineBundle {
  let snapshot: AudioEngineSnapshot = { ...INITIAL_AUDIO_ENGINE_SNAPSHOT };
  const listeners = new Set<(snap: AudioEngineSnapshot) => void>();

  const engine: IStudioAudioEngine = {
    unlock: vi.fn().mockResolvedValue(undefined),
    getAudioContextState: vi.fn(() => 'running' as const),
    playDrum: vi.fn(),
    noteOn: vi.fn(),
    noteOff: vi.fn(),
    setProject: vi.fn(),
    startTransport: vi.fn(),
    stopTransport: vi.fn(),
    setBpm: vi.fn(),
    setVibe: vi.fn(),
    triggerSfx: vi.fn(),
    triggerCallout: vi.fn(),
    startFourBarRecording: vi.fn(),
    finishRecordingEarly: vi.fn(),
    cancelRecording: vi.fn(),
    startCustomSampleRecording: vi.fn().mockResolvedValue(undefined),
    stopCustomSampleRecording: vi.fn().mockResolvedValue(null),
    cancelCustomSampleRecording: vi.fn(),
    loadCustomSampleBuffer: vi.fn().mockResolvedValue(undefined),
    clearCustomSample: vi.fn(),
    previewSampleRange: vi.fn(),
    stopSamplePreview: vi.fn(),
    startParrotRecording: vi.fn().mockResolvedValue(undefined),
    stopParrotRecording: vi.fn().mockResolvedValue(null),
    cancelParrotRecording: vi.fn(),
    setParrotClipAudio: vi.fn().mockResolvedValue(undefined),
    removeParrotClipAudio: vi.fn(),
    previewParrotClip: vi.fn(),
    stopParrotPreview: vi.fn(),
    bounceSongToWav: vi
      .fn()
      .mockResolvedValue(new Blob([], { type: 'audio/wav' })),
    startMicPitchListener: vi.fn().mockResolvedValue(undefined),
    stopMicPitchListener: vi.fn(),
    getState: vi.fn(() => ({ ...snapshot })),
    subscribe: vi.fn((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    onBeat: vi.fn(() => () => {}),
    onLevel: vi.fn(() => () => {}),
    onRecordingComplete: vi.fn(() => () => {}),
    dispose: vi.fn(),
  };

  const emitSnapshot = (patch: Partial<AudioEngineSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener({ ...snapshot }));
  };

  return { engine, emitSnapshot };
}

afterEach(() => {
  cleanup();
});

describe('FreePlayView', () => {
  it('renders all 6 instruments, Modes & FX drawer with active chips, looper, and rainbow keyboard', () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();

    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
      />
    );

    expect(screen.getByText('Free Play')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Keytar/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Piano/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Space/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Kalimba/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Bass/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /My Sound/i })).toBeTruthy();

    expect(screen.getByRole('radio', { name: /Single/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Auto-Chord/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Rainbow Arp/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Listen to My Piano/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Send to Band/i })).toBeTruthy();

    // Activate Auto-Chord & Echo, then collapse Modes & FX and verify summary chips show
    fireEvent.click(screen.getByRole('radio', { name: /Auto-Chord/i }));
    fireEvent.click(screen.getByRole('button', { name: /Bounce Echo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Modes & FX/i }));

    const chips = screen.getByTestId('freeplay-active-chips');
    expect(chips.textContent).toContain('Auto-Chord');
    expect(chips.textContent).toContain('Echo');
  });

  it('plays Auto-Chord diatonic triad and displays the live chord badge', () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();

    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
      />
    );

    fireEvent.click(screen.getByRole('radio', { name: /Auto-Chord/i }));
    fireEvent.keyDown(window, { code: 'KeyA' });

    expect(screen.getByTestId('freeplay-chord-badge').textContent).toContain(
      'C Major'
    );
    expect(engine.noteOn).toHaveBeenCalledWith(
      'synthUnicorn',
      60,
      expect.any(Number),
      'sparkleKeytar'
    );
    expect(engine.noteOn).toHaveBeenCalledWith(
      'synthUnicorn',
      64,
      expect.any(Number),
      'sparkleKeytar'
    );
    expect(engine.noteOn).toHaveBeenCalledWith(
      'synthUnicorn',
      67,
      expect.any(Number),
      'sparkleKeytar'
    );

    fireEvent.keyUp(window, { code: 'KeyA' });
  });

  it('hides Trim Sound when no sample exists and invokes Trim Sound / My Sounds when populated', async () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();
    const onOpenSampleEditor = vi.fn();
    const onOpenSavedSamples = vi.fn();

    const presetId = 'test-freeplay-sample-preset';
    await saveCustomSamplePreset({
      id: presetId,
      name: 'Meow',
      emoji: '🐱',
      filename: 'sample-meow.wav',
      blobId: 'sample-meow.wav',
      rootMidiNote: 60,
      loopEnabled: false,
      durationSec: 1.2,
      savedAt: new Date().toISOString(),
    });

    try {
      const { rerender } = render(
        <FreePlayView
          vibe="cozyCraft"
          project={project}
          onProjectChange={vi.fn()}
          audioEngine={engine}
          onOpenSampleEditor={onOpenSampleEditor}
          onOpenSavedSamples={onOpenSavedSamples}
        />
      );

      fireEvent.click(screen.getByRole('radio', { name: /My Sound/i }));
      expect(screen.getByRole('button', { name: /Record My Sound/i })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Trim Sound/i })).toBeNull();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /My Sounds/i })).toBeTruthy();
      });

      const withSample = {
        ...project,
        customSample: {
          id: presetId,
          name: 'Meow',
          emoji: '🐱',
          filename: 'sample-meow.wav',
          rootMidiNote: 60,
          loopEnabled: false,
          durationSec: 1.2,
        },
      };

      rerender(
        <FreePlayView
          vibe="cozyCraft"
          project={withSample}
          onProjectChange={vi.fn()}
          audioEngine={engine}
          onOpenSampleEditor={onOpenSampleEditor}
          onOpenSavedSamples={onOpenSavedSamples}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Trim Sound/i }));
      expect(onOpenSampleEditor).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: /My Sounds/i }));
      expect(onOpenSavedSamples).toHaveBeenCalledTimes(1);
    } finally {
      await deleteCustomSamplePreset(presetId);
    }
  });

  it('blocks silent My Sound looper recording and ghost notes when customSample is null', () => {
    const { engine } = createMockAudioEngine();
    const project = { ...dinoStomp(), customSample: null };

    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
      />
    );

    fireEvent.click(screen.getByRole('radio', { name: /My Sound/i }));

    // Tapping a key shows a friendly hint without silently playing or recording ghost notes
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    expect(
      screen.getByText(/Tap 'Record My Sound' above first!/i)
    ).toBeTruthy();
    expect(engine.noteOn).not.toHaveBeenCalled();

    // Pressing Rec Layer must NOT arm recording or play count-in drums
    fireEvent.click(screen.getByRole('button', { name: /Rec Layer/i }));
    expect(
      screen.getByText(
        /Record a sound first \(or pick Piano \/ Keytar\) before looping!/i
      )
    ).toBeTruthy();
    expect(engine.playDrum).not.toHaveBeenCalled();
    expect(screen.queryByText(/Count-in/i)).toBeNull();
  });

  it('shows grown-up mic permission prompt and cancels custom sample recording on unmount', () => {
    const { engine, emitSnapshot } = createMockAudioEngine();
    const project = { ...dinoStomp(), customSample: null };

    const { unmount } = render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
      />
    );

    fireEvent.click(screen.getByRole('radio', { name: /My Sound/i }));
    fireEvent.click(screen.getByRole('button', { name: /Record My Sound/i }));

    act(() => {
      emitSnapshot({ isWaitingForMicPermission: true });
    });

    expect(
      screen.getByText(/Ask a grown-up to tap Allow!/i)
    ).toBeTruthy();
    expect(screen.queryByText('Recording...')).toBeNull();

    unmount();
    expect(engine.cancelCustomSampleRecording).toHaveBeenCalledTimes(1);
  });

  it('records a layer via Add a Layer and exports notes via legacy onSendToStudio', () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();
    const onSendToStudio = vi.fn();

    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
        onSendToStudio={onSendToStudio}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Play Loop/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add a Layer/i }));

    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });

    fireEvent.click(screen.getByRole('button', { name: /Keep Layer/i }));
    expect(screen.getByLabelText('Delete Keytar 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Send to Band/i }));
    expect(onSendToStudio).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ midiNote: 60 })]),
      'synthUnicorn',
      'sparkleKeytar',
      expect.stringContaining('Keytar 1')
    );
    expect(screen.getByText(/Sent 1 note to Band Studio/i)).toBeTruthy();
  });

  it('calls onSendLayersToStudio preserving separate per-layer voices and blocks all-muted export', () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();
    const onSendLayersToStudio = vi.fn();

    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
        onSendLayersToStudio={onSendLayersToStudio}
      />
    );

    // Record Layer 1 with Keytar
    fireEvent.click(screen.getByRole('button', { name: /Play Loop/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add a Layer/i }));
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    fireEvent.click(screen.getByRole('button', { name: /Keep Layer/i }));

    // Record Layer 2 with Kalimba
    fireEvent.click(screen.getByRole('radio', { name: /Kalimba/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add a Layer/i }));
    fireEvent.keyDown(window, { code: 'KeyD' });
    fireEvent.keyUp(window, { code: 'KeyD' });
    fireEvent.click(screen.getByRole('button', { name: /Keep Layer/i }));

    // Mute both layers -> Send to Band warns instead of silently exporting
    fireEvent.click(screen.getByRole('button', { name: /^✨ Keytar 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /^🔔 Kalimba 2/i }));
    fireEvent.click(screen.getByRole('button', { name: /Send to Band/i }));

    expect(
      screen.getByText(/Unmute at least one layer to send it to the band!/i)
    ).toBeTruthy();
    expect(onSendLayersToStudio).not.toHaveBeenCalled();

    // Unmute both layers -> exports 2 distinct layers with original voices
    fireEvent.click(screen.getByRole('button', { name: /^✨ Keytar 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /^🔔 Kalimba 2/i }));
    fireEvent.click(screen.getByRole('button', { name: /Send to Band/i }));

    expect(onSendLayersToStudio).toHaveBeenCalledTimes(1);
    const exported = onSendLayersToStudio.mock.calls[0][0] as FreePlayLayer[];
    expect(exported).toHaveLength(2);
    expect(exported[0].voice).toBe('sparkleKeytar');
    expect(exported[0].member).toBe('synthUnicorn');
    expect(exported[1].voice).toBe('kalimbaBell');
    expect(exported[1].member).toBe('synthUnicorn');
  });

  it('persists layers across unmount/remount and restores Clear All via Undo', () => {
    const { engine } = createMockAudioEngine();
    const project = dinoStomp();
    let storedLayers: FreePlayLayer[] = [];
    const onPersistedLayersChange = vi.fn((next: FreePlayLayer[]) => {
      storedLayers = next;
    });

    const first = render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
        persistedLayers={storedLayers}
        onPersistedLayersChange={onPersistedLayersChange}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Play Loop/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add a Layer/i }));
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    fireEvent.click(screen.getByRole('button', { name: /Keep Layer/i }));

    expect(storedLayers).toHaveLength(1);
    first.unmount();

    // Remount as if returning from Practice or Studio tab
    render(
      <FreePlayView
        vibe="showtime"
        project={project}
        onProjectChange={vi.fn()}
        audioEngine={engine}
        persistedLayers={storedLayers}
        onPersistedLayersChange={onPersistedLayersChange}
      />
    );

    expect(screen.getByLabelText('Delete Keytar 1')).toBeTruthy();

    // Clear All must stay undoable
    fireEvent.click(screen.getByRole('button', { name: /Clear All/i }));
    expect(screen.queryByLabelText('Delete Keytar 1')).toBeNull();

    const undoButton = screen.getByRole('button', { name: /Undo/i });
    expect((undoButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(undoButton);

    expect(screen.getByLabelText('Delete Keytar 1')).toBeTruthy();
  });
});
