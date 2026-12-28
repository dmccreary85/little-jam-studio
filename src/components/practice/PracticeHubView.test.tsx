import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_AUDIO_ENGINE_SNAPSHOT,
  type IStudioAudioEngine,
} from '../../core/audioContract';
import {
  ALL_BUILTIN_PRACTICE_SONGS,
  getPracticeSongById,
  PRACTICE_SONGS,
  PRO_PRACTICE_SONGS,
} from '../../core/practiceSongs';
import { PRODUCER_MISSIONS } from '../../core/producerMissions';
import {
  deleteCustomPracticeSong,
  listCustomPracticeSongs,
} from '../../core/storage';
import { PracticeHubView } from './PracticeHubView';

function createMockAudioEngine(): IStudioAudioEngine {
  return {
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
    getState: vi.fn(() => ({ ...INITIAL_AUDIO_ENGINE_SNAPSHOT })),
    subscribe: vi.fn(() => () => {}),
    onBeat: vi.fn(() => () => {}),
    onLevel: vi.fn(() => () => {}),
    onRecordingComplete: vi.fn(() => () => {}),
    dispose: vi.fn(),
  };
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('PracticeHubView', () => {
  it('renders the 4 illustrated overview cards and mic listener cleanly', () => {
    const engine = createMockAudioEngine();
    const { container } = render(
      <PracticeHubView vibe="showtime" audioEngine={engine} />
    );

    expect(screen.getByText(/Song Coach · 16 Songs/i)).toBeTruthy();
    expect(screen.getByText(/Copy the Parrot · Ear Game/i)).toBeTruthy();
    expect(screen.getByText(/Keyboard Explorer · 4 Lessons/i)).toBeTruthy();
    expect(screen.getByText(/Producer Lab · 6 Missions/i)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Listen to My Piano/i })
    ).toBeTruthy();

    expect(container.textContent?.toLowerCase()).not.toContain('usb-midi');
    expect(container.textContent?.toLowerCase()).not.toContain('mic pitch');
  });

  it('opens Song Coach with simplified controls, unified colors, and advances notes in Wait-for-Me mode', async () => {
    const engine = createMockAudioEngine();
    const { container } = render(
      <PracticeHubView vibe="showtime" audioEngine={engine} />
    );

    await act(async () => {
      fireEvent.click(screen.getByText(/Song Coach · 16 Songs/i));
    });

    for (const song of PRACTICE_SONGS) {
      expect(screen.getByText(new RegExp(song.title, 'i'))).toBeTruthy();
    }

    // Simplified mode & speed controls (no Any Octave button or duplicate range slider)
    expect(screen.getByRole('radio', { name: /Wait for Me/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Keep Going/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Any Octave/i })).toBeNull();
    expect(container.querySelector('input[type="range"]')).toBeNull();
    expect(screen.getByRole('radio', { name: '1.0x' })).toBeTruthy();

    // Unified A (#9B5DE5) and B (#FF66B3) colors on PracticeKeyboard
    const keyA = container.querySelector('[data-midi-note="69"]') as HTMLElement | null;
    const keyB = container.querySelector('[data-midi-note="71"]') as HTMLElement | null;
    expect(keyA?.style.getPropertyValue('--key-color')).toBe('#9B5DE5');
    expect(keyB?.style.getPropertyValue('--key-color')).toBe('#FF66B3');

    // First note of Twinkle Twinkle is C4 (KeyA)
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    expect(screen.getByText('1 / 14')).toBeTruthy();
  });

  it('resets Song Coach cleanly to note 0 if a key or Play is pressed mid-Hear Song demo', async () => {
    vi.useFakeTimers();
    const engine = createMockAudioEngine();
    render(<PracticeHubView vibe="showtime" audioEngine={engine} />);

    await act(async () => {
      fireEvent.click(screen.getByText(/Song Coach · 16 Songs/i));
    });

    // Start Hear Song demo on Twinkle Twinkle (C4, C4, G4, G4, A4...)
    fireEvent.click(screen.getByRole('button', { name: /Hear Song/i }));
    expect(screen.getByRole('button', { name: /Stop Demo/i })).toBeTruthy();

    // Advance demo several notes into the middle of the song (past C4, C4, G4, G4 -> onto A4)
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    // Kid taps C4 (note 0) mid-demo: must reset to note 0 and count note 0 as matched (1 / 14)
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });

    expect(screen.getByRole('button', { name: /Hear Song/i })).toBeTruthy();
    expect(screen.getByText('1 / 14')).toBeTruthy();

    // Second C4 matches note 1 cleanly -> 2 / 14 (proving we weren't dropped into note 5!)
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    expect(screen.getByText('2 / 14')).toBeTruthy();

    // Also verify pressing Play mid-Hear Song resets to note 0 ("Twin-")
    fireEvent.click(screen.getByRole('button', { name: /Hear Song/i }));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    fireEvent.click(screen.getByRole('button', { name: /Play/i }));

    expect(screen.getByText('0 / 14')).toBeTruthy();
    expect(screen.getByText(/Play C — "Twin-"/i)).toBeTruthy();
  });

  it('opens Keyboard Explorer, shows 2 Black Twins landmark, and celebrates lesson completion', () => {
    const engine = createMockAudioEngine();
    render(<PracticeHubView vibe="cozyCraft" audioEngine={engine} />);

    fireEvent.click(screen.getByText(/Keyboard Explorer · 4 Lessons/i));
    expect(screen.getByLabelText('Two black keys landmark')).toBeTruthy();

    // Lesson 1 sequence: C, D, E, C, D, E (A, S, D, A, S, D)
    for (const code of ['KeyA', 'KeyS', 'KeyD', 'KeyA', 'KeyS', 'KeyD']) {
      fireEvent.keyDown(window, { code });
      fireEvent.keyUp(window, { code });
    }

    expect(engine.triggerCallout).toHaveBeenCalledWith('awesome-riff');
    expect(screen.getByText(/Rainbow Notes Complete/i)).toBeTruthy();
  });

  it('opens Copy the Parrot with 3 difficulty levels and clear Listen vs Your Turn badges', () => {
    vi.useFakeTimers();
    const engine = createMockAudioEngine();
    render(<PracticeHubView vibe="showtime" audioEngine={engine} />);

    fireEvent.click(screen.getByText(/Copy the Parrot · Ear Game/i));
    expect(screen.getByRole('radio', { name: /Starter/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Groovy/i })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Superstar/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Play Melody/i }));
    expect(screen.getByText('👂 Listen...')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByText('🎹 Your turn!')).toBeTruthy();
  });

  it('opens Producer Lab with all 6 missions, completion checkmarks, and Start Mission callback', () => {
    const engine = createMockAudioEngine();
    const onStartProducerMission = vi.fn();

    render(
      <PracticeHubView
        vibe="showtime"
        audioEngine={engine}
        completedMissions={['buildFirstBeat']}
        onStartProducerMission={onStartProducerMission}
      />
    );

    fireEvent.click(screen.getByText(/Producer Lab · 6 Missions/i));

    expect(
      screen.getByText(/Guided studio mini-adventures/i)
    ).toBeTruthy();

    for (const mission of PRODUCER_MISSIONS) {
      expect(screen.getByText(mission.title)).toBeTruthy();
    }

    expect(screen.getByText(/1 \/ 6/)).toBeTruthy();
    expect(screen.getByLabelText('Mission completed')).toBeTruthy();

    const startButtons = screen.getAllByRole('button', {
      name: /Mission in Studio/i,
    });
    expect(startButtons).toHaveLength(6);
    fireEvent.click(startButtons[1]);
    expect(onStartProducerMission).toHaveBeenCalledWith('lockInBassline');
  });

  it('filters songs by difficulty and creates, plays, and deletes a custom song in SongCreatorModal', async () => {
    const engine = createMockAudioEngine();
    render(<PracticeHubView vibe="showtime" audioEngine={engine} />);

    await act(async () => {
      fireEvent.click(screen.getByText(/Song Coach · 16 Songs/i));
    });

    // Difficulty filter pills work cleanly
    fireEvent.click(screen.getByRole('radio', { name: /Superstar/i }));
    expect(screen.getByText(/When the Saints Go Marching In/i)).toBeTruthy();
    expect(screen.queryByText(/Hot Cross Buns/i)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /All \(16\)/i }));
    expect(screen.getByText(/Hot Cross Buns/i)).toBeTruthy();

    // Open Custom Song Maker modal
    fireEvent.click(screen.getByRole('button', { name: /Add Song/i }));
    expect(
      screen.getByRole('dialog', { name: /Create Custom Song/i })
    ).toBeTruthy();

    // Tap Keys tab appends notes when pressing keyboard keys
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    fireEvent.keyDown(window, { code: 'KeyD' });
    fireEvent.keyUp(window, { code: 'KeyD' });
    expect(screen.getByText(/2 notes/i)).toBeTruthy();

    // Switch to Quick Notes tab, enter a title and melody, and save
    fireEvent.click(screen.getByRole('tab', { name: /Quick Notes/i }));
    fireEvent.change(screen.getByLabelText(/Song Name/i), {
      target: { value: 'Rainbow Rocket' },
    });
    fireEvent.change(screen.getByLabelText(/Notes \(C D E/i), {
      target: { value: 'C D E C | E F G2' },
    });
    fireEvent.change(screen.getByLabelText(/Lyrics \(optional/i), {
      target: { value: 'Zoom up high now fly to space' },
    });
    expect(screen.getByText(/7 notes/i)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & Play/i }));
    });

    // Modal closed and new custom song appears in Song Coach with custom controls
    expect(
      screen.queryByRole('dialog', { name: /Create Custom Song/i })
    ).toBeNull();
    expect(
      screen.getByRole('option', { name: /Rainbow Rocket/i })
    ).toBeTruthy();
    expect(
      screen.getByText(/Press C to start Rainbow Rocket!/i)
    ).toBeTruthy();
    expect(screen.getByText(/✨ Custom/i)).toBeTruthy();
    expect(screen.getByText('0 / 7')).toBeTruthy();

    // Delete shows undo toast and removes song cleanly
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Delete Rainbow Rocket/i })
      );
    });
    expect(screen.getByText(/Deleted “Rainbow Rocket”/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Undo/i })).toBeTruthy();
  });

  it('copies an AI song prompt and loads a fenced AI JSON reply inside AI & Import tab', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const origClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      'clipboard'
    );
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    try {
      const engine = createMockAudioEngine();
      render(<PracticeHubView vibe="showtime" audioEngine={engine} />);

      await act(async () => {
        fireEvent.click(screen.getByText(/Song Coach · 16 Songs/i));
      });
      fireEvent.click(screen.getByRole('button', { name: /Add Song/i }));
      fireEvent.click(screen.getByRole('tab', { name: /AI & Import/i }));

      fireEvent.change(screen.getByLabelText(/Song to ask your AI for/i), {
        target: { value: 'Bluey Theme' },
      });

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: /Copy AI Prompt/i })
        );
      });

      expect(writeText).toHaveBeenCalledTimes(1);
      const copiedPrompt = writeText.mock.calls[0][0] as string;
      expect(copiedPrompt).toContain('"Bluey Theme"');
      expect(copiedPrompt).toContain('MIDI 60 (C4) through 72 (C5)');
      expect(copiedPrompt).toContain('"midiNote"');

      // Paste a realistic AI reply with prose + ```json markdown fences
      const aiReply = [
        'Here is your kid-friendly Bluey Theme for Little Jam Studio!',
        '```json',
        JSON.stringify({
          title: 'Bluey Theme',
          emoji: '🐶',
          difficulty: 'groovy',
          baseBpm: 112,
          bandMate: 'dinoDrummer',
          notes: [
            { id: 0, midiNote: 64, startBeat: 0, durationBeats: 1, lyric: 'Mum!', finger: 3 },
            { id: 1, midiNote: 67, startBeat: 1, durationBeats: 1, lyric: 'Dad!', finger: 5 },
            { id: 2, midiNote: 69, startBeat: 2, durationBeats: 1, lyric: 'Bin-', finger: 4 },
            { id: 3, midiNote: 72, startBeat: 3, durationBeats: 2, lyric: 'go!', finger: 5 },
          ],
        }),
        '```',
      ].join('\n');

      fireEvent.change(
        screen.getByLabelText(/Paste AI Reply \(JSON or Quick Notes\)/i),
        { target: { value: aiReply } }
      );
      fireEvent.click(
        screen.getByRole('button', { name: /Load Pasted Song/i })
      );

      expect(screen.getByText(/Loaded "Bluey Theme"/i)).toBeTruthy();
      expect(screen.getByText(/4 notes · 5 beats/i)).toBeTruthy();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Save & Play/i }));
      });

      expect(
        screen.getByRole('option', { name: /Bluey Theme/i })
      ).toBeTruthy();
    } finally {
      if (origClipboard) {
        Object.defineProperty(navigator, 'clipboard', origClipboard);
      } else {
        delete (navigator as unknown as Record<string, unknown>).clipboard;
      }
    }
  });

  it('unlocks all 8 Pro Challenge songs, Pro (8) filter, and SVG TrebleStaffStrip in Pro Jam mode', async () => {
    // Clean any custom songs persisted by prior tests so the 24 built-in count is exact
    for (const saved of await listCustomPracticeSongs()) {
      await deleteCustomPracticeSong(saved.id);
    }

    expect(PRACTICE_SONGS).toHaveLength(16);
    expect(PRO_PRACTICE_SONGS).toHaveLength(8);
    expect(ALL_BUILTIN_PRACTICE_SONGS).toHaveLength(24);

    for (const song of PRO_PRACTICE_SONGS) {
      expect(song.proPack).toBe(true);
      expect(song.notes.length).toBeGreaterThanOrEqual(20);
      expect(getPracticeSongById(song.id)?.title).toBe(song.title);
      for (const note of song.notes) {
        expect(note.midiNote).toBeGreaterThanOrEqual(60);
        expect(note.midiNote).toBeLessThanOrEqual(72);
        expect(note.durationBeats).toBeGreaterThan(0);
        expect(note.finger).toBeGreaterThanOrEqual(1);
        expect(note.finger).toBeLessThanOrEqual(5);
      }
    }

    const engine = createMockAudioEngine();
    const { container } = render(
      <PracticeHubView vibe="showtime" studioTier="pro" audioEngine={engine} />
    );

    expect(
      screen.getByText(/Song Coach · 24 Songs \(incl\. 8 Pro Classics\)/i)
    ).toBeTruthy();

    await act(async () => {
      fireEvent.click(
        screen.getByText(/Song Coach · 24 Songs \(incl\. 8 Pro Classics\)/i)
      );
    });

    expect(screen.getByRole('radio', { name: /All \(24\)/i })).toBeTruthy();
    const proPill = screen.getByRole('radio', { name: /Pro \(8\)/i });
    expect(proPill).toBeTruthy();

    // Filter to the 8 Pro Classics and verify all 8 render
    fireEvent.click(proPill);
    for (const song of PRO_PRACTICE_SONGS) {
      expect(
        screen.getByRole('option', {
          name: (label) => label.includes(song.title),
        })
      ).toBeTruthy();
    }
    expect(screen.queryByText(/Hot Cross Buns/i)).toBeNull();

    // Select Für Elise and verify SVG TrebleStaffStrip renders cleanly with active note
    fireEvent.click(screen.getByRole('option', { name: /Für Elise/i }));
    const staffStrip = screen.getByLabelText('Treble clef sheet music strip');
    expect(staffStrip).toBeTruthy();
    expect(container.querySelector('.sc-staff-svg')).toBeTruthy();
    expect(
      container.querySelector('[data-staff-active="true"]')
    ).toBeTruthy();
  });

  it('renders Pro timing HUD, accuracy & streak tracking, gold stars, Click toggle, and Staff toggle cleanly', async () => {
    const engine = createMockAudioEngine();
    render(
      <PracticeHubView vibe="cozyCraft" studioTier="pro" audioEngine={engine} />
    );

    await act(async () => {
      fireEvent.click(
        screen.getByText(/Song Coach · 24 Songs \(incl\. 8 Pro Classics\)/i)
      );
    });

    // Staff toggle starts ON in Pro mode and hides/shows the treble staff cleanly
    const staffBtn = screen.getByRole('button', { name: /Staff/i });
    expect(staffBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Treble clef sheet music strip')).toBeTruthy();

    fireEvent.click(staffBtn);
    expect(staffBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByLabelText('Treble clef sheet music strip')).toBeNull();

    fireEvent.click(staffBtn);
    expect(staffBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Treble clef sheet music strip')).toBeTruthy();

    // Practice metronome Click toggle appears in Pro mode
    const clickBtn = screen.getByRole('button', { name: /Click/i });
    expect(clickBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(clickBtn);
    expect(clickBtn.getAttribute('aria-pressed')).toBe('true');

    // Live Pro HUD shows initial streak & accuracy
    expect(screen.getByLabelText('Combo streak 0x')).toBeTruthy();
    expect(screen.getByLabelText('Accuracy ready')).toBeTruthy();

    // Play first two notes of Twinkle Twinkle (C4, C4 -> KeyA, KeyA) cleanly
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });

    expect(screen.getByLabelText('Combo streak 2x')).toBeTruthy();
    expect(screen.getByLabelText('Accuracy 100 percent')).toBeTruthy();
    expect(screen.getByText(/Perfect!/i)).toBeTruthy();

    // Wrong key on note 3 (G4) gently resets streak without blocking, then G4 advances with 67% first-try accuracy
    fireEvent.keyDown(window, { code: 'KeyS' }); // D4 (wrong)
    fireEvent.keyUp(window, { code: 'KeyS' });
    expect(screen.getByLabelText('Combo streak 0x')).toBeTruthy();

    fireEvent.keyDown(window, { code: 'KeyG' }); // G4 (correct)
    fireEvent.keyUp(window, { code: 'KeyG' });
    expect(screen.getByLabelText('Combo streak 1x')).toBeTruthy();
    expect(screen.getByLabelText('Accuracy 67 percent')).toBeTruthy();

    // Finish remaining 11 notes of Twinkle Twinkle to verify celebratory 3-Gold-Star summary card
    for (const code of [
      'KeyG',
      'KeyH',
      'KeyH',
      'KeyG',
      'KeyF',
      'KeyF',
      'KeyD',
      'KeyD',
      'KeyS',
      'KeyS',
      'KeyA',
    ]) {
      fireEvent.keyDown(window, { code });
      fireEvent.keyUp(window, { code });
    }
    expect(screen.getByLabelText('3 out of 3 gold stars')).toBeTruthy();
    expect(screen.getByText('93%')).toBeTruthy();
    expect(screen.getByText(/Gold Star Performance!/i)).toBeTruthy();

    // Switch to Keep Going, restart, press Play, and nail beat-0 C4 with Perfect timing
    fireEvent.click(screen.getByRole('button', { name: /Restart/i }));
    fireEvent.click(screen.getByRole('radio', { name: /Keep Going/i }));
    fireEvent.click(screen.getByRole('button', { name: /Play/i }));

    fireEvent.keyDown(window, { code: 'KeyA' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    expect(screen.getByLabelText('Combo streak 1x')).toBeTruthy();
    expect(screen.getByLabelText('Accuracy 100 percent')).toBeTruthy();
    expect(screen.getByText('1 / 14')).toBeTruthy();
  });
});
