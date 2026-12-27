import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IStudioAudioEngine } from '../../core/audioContract';
import { normalizedKeyCenterX } from '../../core/freePlayTheory';
import { BandMemberMeta } from '../../core/models';
import { PRACTICE_SONGS, SongDifficultyMeta } from '../../core/practiceSongs';
import { exportPracticeSongJson } from '../../core/songImporter';
import {
  deleteCustomPracticeSong,
  listCustomPracticeSongs,
  saveCustomPracticeSong,
} from '../../core/storage';
import { MusicalPalette } from '../../core/theme';
import type { BandVibe, PracticeSong, SongDifficulty } from '../../core/types';
import { PracticeKeyboard } from './PracticeKeyboard';
import { SongCreatorModal } from './SongCreatorModal';

export type SongCoachMode = 'waitForMe' | 'jamFlow';
type SongFilter = 'all' | SongDifficulty | 'custom';

export interface PracticeMicSignal {
  midiNote: number;
  seq: number;
}

export interface SongCoachViewProps {
  vibe: BandVibe;
  audioEngine: IStudioAudioEngine;
  showFingerNumbers: boolean;
  octaveForgiving: boolean;
  micSignal: PracticeMicSignal | null;
  onUserKeyTap?: () => void;
  onCelebrate?: () => void;
}

const LOOKAHEAD_BEATS = 4.5;
const HIT_LINE_PERCENT = 82;
const SPEED_PRESETS = [0.6, 0.8, 1.0, 1.2] as const;

const POSITIVE_PHRASES = [
  'Sparkle note!',
  'Awesome!',
  'You got it!',
  'Super groove!',
  'Way to go!',
  'Super riff!',
] as const;

function slugifySongFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'little-jam-practice-song'}.json`;
}

function friendlyNoteLabel(midiNote: number): string {
  if (midiNote === 70) return 'B♭';
  return MusicalPalette.noteLetter(midiNote);
}

export function SongCoachView({
  vibe,
  audioEngine,
  showFingerNumbers,
  octaveForgiving,
  micSignal,
  onUserKeyTap,
  onCelebrate,
}: SongCoachViewProps) {
  const [customSongs, setCustomSongs] = useState<PracticeSong[]>([]);
  const [songFilter, setSongFilter] = useState<SongFilter>('all');
  const [creatorOpen, setCreatorOpen] = useState<boolean>(false);
  const [editingSong, setEditingSong] = useState<PracticeSong | null>(null);
  const [undoDeletedSong, setUndoDeletedSong] = useState<PracticeSong | null>(
    null
  );
  const [exportToast, setExportToast] = useState<string | null>(null);

  const [selectedSong, setSelectedSong] = useState<PracticeSong>(
    PRACTICE_SONGS[0]
  );
  const [mode, setMode] = useState<SongCoachMode>('waitForMe');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [currentNoteIndex, setCurrentNoteIndex] = useState<number>(0);
  const [waitingForNote, setWaitingForNote] = useState<boolean>(false);
  const [completedNoteIds, setCompletedNoteIds] = useState<Set<number>>(
    () => new Set()
  );
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [completedSongIds, setCompletedSongIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bannerMessage, setBannerMessage] = useState<string>(
    `Tap ${friendlyNoteLabel(PRACTICE_SONGS[0].notes[0]?.midiNote ?? 60)} or press Play!`
  );
  const [previewActiveNote, setPreviewActiveNote] = useState<number | null>(
    null
  );
  const [pressedNotes, setPressedNotes] = useState<Set<number>>(
    () => new Set()
  );
  const [spriteExcited, setSpriteExcited] = useState<boolean>(false);

  // Refs for 60fps RAF loop without stale closures
  const songRef = useRef(selectedSong);
  songRef.current = selectedSong;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const speedRef = useRef(speedMultiplier);
  speedRef.current = speedMultiplier;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isCompletedRef = useRef(isCompleted);
  isCompletedRef.current = isCompleted;
  const currentBeatRef = useRef(currentBeat);
  currentBeatRef.current = currentBeat;
  const currentNoteIndexRef = useRef(currentNoteIndex);
  currentNoteIndexRef.current = currentNoteIndex;
  const waitingForNoteRef = useRef(waitingForNote);
  waitingForNoteRef.current = waitingForNote;
  const completedNoteIdsRef = useRef(completedNoteIds);
  completedNoteIdsRef.current = completedNoteIds;
  const octaveForgivingRef = useRef(octaveForgiving);
  octaveForgivingRef.current = octaveForgiving;

  const previewRunIdRef = useRef<number>(0);
  const isPreviewingRef = useRef<boolean>(false);
  const previewTimersRef = useRef<number[]>([]);
  const previewSoundingRef = useRef<number | null>(null);
  const spriteTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const exportToastTimerRef = useRef<number | null>(null);
  const lastMicSeqRef = useRef<number>(0);

  // Load saved custom practice songs from IndexedDB / memory storage
  useEffect(() => {
    let active = true;
    void listCustomPracticeSongs().then((loaded) => {
      if (!active) return;
      setCustomSongs(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const allSongs = useMemo(
    () => [...PRACTICE_SONGS, ...customSongs],
    [customSongs]
  );

  const filteredSongs = useMemo(() => {
    if (songFilter === 'all') return allSongs;
    if (songFilter === 'custom') return customSongs;
    return allSongs.filter((song) => song.difficulty === songFilter);
  }, [allSongs, customSongs, songFilter]);

  const resetSongPositionToStart = useCallback(() => {
    currentBeatRef.current = 0;
    currentNoteIndexRef.current = 0;
    waitingForNoteRef.current = false;
    completedNoteIdsRef.current = new Set();
    isCompletedRef.current = false;

    setCurrentBeat(0);
    setCurrentNoteIndex(0);
    setWaitingForNote(false);
    setCompletedNoteIds(new Set());
    setIsCompleted(false);
  }, []);

  const stopPreview = useCallback(() => {
    previewRunIdRef.current += 1;
    isPreviewingRef.current = false;
    for (const id of previewTimersRef.current) {
      window.clearTimeout(id);
    }
    previewTimersRef.current = [];
    if (previewSoundingRef.current !== null) {
      audioEngine.noteOff('synthUnicorn', previewSoundingRef.current);
      previewSoundingRef.current = null;
    }
    setPreviewActiveNote(null);
    setIsPreviewing(false);
  }, [audioEngine]);

  const pulseSprite = useCallback(() => {
    setSpriteExcited(true);
    if (spriteTimerRef.current !== null) {
      window.clearTimeout(spriteTimerRef.current);
    }
    spriteTimerRef.current = window.setTimeout(() => {
      setSpriteExcited(false);
      spriteTimerRef.current = null;
    }, 260);
  }, []);

  const finishSong = useCallback(() => {
    const song = songRef.current;
    isPlayingRef.current = false;
    waitingForNoteRef.current = false;
    isCompletedRef.current = true;
    currentBeatRef.current = song.totalBeats;

    setIsPlaying(false);
    setWaitingForNote(false);
    setIsCompleted(true);
    setCurrentBeat(song.totalBeats);
    setBannerMessage(`Woohoo! You rocked ${song.title}!`);
    setCompletedSongIds((prev) => new Set(prev).add(song.id));

    audioEngine.triggerCallout('awesome-riff');
    audioEngine.triggerSfx('crowdCheer');
    onCelebrate?.();
  }, [audioEngine, onCelebrate]);

  const resetSong = useCallback(
    (song: PracticeSong = songRef.current) => {
      stopPreview();
      isPlayingRef.current = false;
      currentBeatRef.current = 0;
      currentNoteIndexRef.current = 0;
      waitingForNoteRef.current = false;
      completedNoteIdsRef.current = new Set();
      isCompletedRef.current = false;

      setIsPlaying(false);
      setCurrentBeat(0);
      setCurrentNoteIndex(0);
      setWaitingForNote(false);
      setCompletedNoteIds(new Set());
      setIsCompleted(false);
      const first = song.notes[0];
      setBannerMessage(
        first
          ? `Press ${friendlyNoteLabel(first.midiNote)} to start ${song.title}!`
          : 'Ready to play!'
      );
    },
    [stopPreview]
  );

  const handleSelectSong = useCallback(
    (song: PracticeSong) => {
      setSelectedSong(song);
      songRef.current = song;
      resetSong(song);
    },
    [resetSong]
  );

  const handleTogglePlay = useCallback(() => {
    void audioEngine.unlock();
    const wasPreviewing = isPreviewingRef.current;
    stopPreview();

    if (wasPreviewing) {
      resetSongPositionToStart();
    }

    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      waitingForNoteRef.current = false;
      setIsPlaying(false);
      setWaitingForNote(false);
      return;
    }

    if (isCompletedRef.current) {
      resetSong(songRef.current);
    }

    isPlayingRef.current = true;
    setIsPlaying(true);

    const target = songRef.current.notes[currentNoteIndexRef.current];
    if (modeRef.current === 'waitForMe' && target) {
      if (currentBeatRef.current >= target.startBeat) {
        currentBeatRef.current = target.startBeat;
        waitingForNoteRef.current = true;
        setCurrentBeat(target.startBeat);
        setWaitingForNote(true);
        setBannerMessage(
          target.lyric
            ? `Play ${friendlyNoteLabel(target.midiNote)} — "${target.lyric}"`
            : `Play ${friendlyNoteLabel(target.midiNote)}!`
        );
      } else {
        setBannerMessage(`Get ready for ${friendlyNoteLabel(target.midiNote)}!`);
      }
    } else {
      setBannerMessage(`Keep going with ${songRef.current.title}!`);
    }
  }, [audioEngine, resetSong, resetSongPositionToStart, stopPreview]);

  const handleSwitchMode = useCallback((nextMode: SongCoachMode) => {
    setMode(nextMode);
    modeRef.current = nextMode;
    waitingForNoteRef.current = false;
    setWaitingForNote(false);

    if (isPlayingRef.current && nextMode === 'waitForMe') {
      const target = songRef.current.notes[currentNoteIndexRef.current];
      if (target && currentBeatRef.current >= target.startBeat) {
        currentBeatRef.current = target.startBeat;
        waitingForNoteRef.current = true;
        setCurrentBeat(target.startBeat);
        setWaitingForNote(true);
      }
    }
  }, []);

  const handleTogglePreview = useCallback(() => {
    void audioEngine.unlock();
    if (isPreviewingRef.current) {
      stopPreview();
      resetSongPositionToStart();
      setBannerMessage(`Your turn to play ${songRef.current.title}!`);
      return;
    }

    isPlayingRef.current = false;
    waitingForNoteRef.current = false;
    setIsPlaying(false);
    setWaitingForNote(false);
    resetSongPositionToStart();

    const song = songRef.current;
    const bps = (song.baseBpm * speedRef.current) / 60;
    const runId = ++previewRunIdRef.current;
    isPreviewingRef.current = true;
    setIsPreviewing(true);
    setBannerMessage(`Listening to ${song.title}...`);

    let lastEndMs = 0;
    for (const note of song.notes) {
      const startMs = Math.max(0, Math.round((note.startBeat / bps) * 1000));
      const holdMs = Math.max(120, Math.round((note.durationBeats / bps) * 850));
      const endMs = startMs + holdMs;
      if (endMs > lastEndMs) lastEndMs = endMs;

      const startTimer = window.setTimeout(() => {
        if (previewRunIdRef.current !== runId) return;
        previewSoundingRef.current = note.midiNote;
        currentBeatRef.current = note.startBeat;
        currentNoteIndexRef.current = note.id;
        setCurrentBeat(note.startBeat);
        setCurrentNoteIndex(note.id);
        setPreviewActiveNote(note.midiNote);
        audioEngine.noteOn('synthUnicorn', note.midiNote, 96, 'funkyPiano');
      }, startMs);

      const stopTimer = window.setTimeout(() => {
        if (previewRunIdRef.current !== runId) return;
        audioEngine.noteOff('synthUnicorn', note.midiNote);
        if (previewSoundingRef.current === note.midiNote) {
          previewSoundingRef.current = null;
        }
        setPreviewActiveNote(null);
      }, endMs);

      previewTimersRef.current.push(startTimer, stopTimer);
    }

    const doneTimer = window.setTimeout(() => {
      if (previewRunIdRef.current !== runId) return;
      isPreviewingRef.current = false;
      setIsPreviewing(false);
      setPreviewActiveNote(null);
      resetSongPositionToStart();
      setBannerMessage(`Your turn to play ${song.title}!`);
    }, lastEndMs + 120);

    previewTimersRef.current.push(doneTimer);
  }, [audioEngine, resetSongPositionToStart, stopPreview]);

  // 60fps Song Playhead Tick
  useEffect(() => {
    if (!isPlaying || isCompleted) return;
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const song = songRef.current;
      const bps = (song.baseBpm * speedRef.current) / 60;
      const beatAdvance = dtSec * bps;

      if (modeRef.current === 'waitForMe') {
        const target = song.notes[currentNoteIndexRef.current];
        if (!target) {
          finishSong();
          return;
        }
        if (waitingForNoteRef.current) {
          currentBeatRef.current = target.startBeat;
        } else {
          const nextBeat = currentBeatRef.current + beatAdvance;
          if (nextBeat >= target.startBeat) {
            currentBeatRef.current = target.startBeat;
            waitingForNoteRef.current = true;
            setWaitingForNote(true);
            setBannerMessage(
              target.lyric
                ? `Play ${friendlyNoteLabel(target.midiNote)} — "${target.lyric}"`
                : `Play ${friendlyNoteLabel(target.midiNote)}!`
            );
          } else {
            currentBeatRef.current = nextBeat;
          }
          setCurrentBeat(currentBeatRef.current);
        }
      } else {
        currentBeatRef.current += beatAdvance;
        let idx = currentNoteIndexRef.current;
        while (
          idx < song.notes.length - 1 &&
          currentBeatRef.current > song.notes[idx].startBeat + 0.55
        ) {
          idx += 1;
        }
        if (idx !== currentNoteIndexRef.current) {
          currentNoteIndexRef.current = idx;
          setCurrentNoteIndex(idx);
        }
        setCurrentBeat(currentBeatRef.current);

        if (currentBeatRef.current >= song.totalBeats) {
          finishSong();
          return;
        }
      }

      if (isPlayingRef.current && !isCompletedRef.current) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [finishSong, isCompleted, isPlaying]);

  // Core Note Evaluation (touch, keyboard, or acoustic mic)
  const evaluatePlayedNote = useCallback(
    (midiNote: number, fromMic = false) => {
      if (isCompletedRef.current) return;

      // Always reset cleanly to note 0 when interrupting Hear Song demo preview!
      const interruptedPreview = isPreviewingRef.current;
      if (interruptedPreview) {
        stopPreview();
        resetSongPositionToStart();
      }

      const song = songRef.current;
      const forgiving = fromMic ? true : octaveForgivingRef.current;

      // Auto-start Wait-for-Me (or Keep Going after interrupting preview) from note 0!
      if (!isPlayingRef.current && modeRef.current === 'waitForMe') {
        isPlayingRef.current = true;
        setIsPlaying(true);
        const first = song.notes[0];
        if (first) {
          currentNoteIndexRef.current = 0;
          currentBeatRef.current = first.startBeat;
          waitingForNoteRef.current = true;
          setCurrentNoteIndex(0);
          setCurrentBeat(first.startBeat);
          setWaitingForNote(true);
        }
      } else if (!isPlayingRef.current && interruptedPreview) {
        isPlayingRef.current = true;
        setIsPlaying(true);
        setBannerMessage(`Keep going with ${song.title}!`);
      }

      if (!isPlayingRef.current) return;

      if (modeRef.current === 'waitForMe') {
        const target = song.notes[currentNoteIndexRef.current];
        if (!target) return;

        if (MusicalPalette.matches(midiNote, target.midiNote, forgiving)) {
          const nextDone = new Set(completedNoteIdsRef.current);
          nextDone.add(target.id);
          completedNoteIdsRef.current = nextDone;
          setCompletedNoteIds(nextDone);

          waitingForNoteRef.current = false;
          setWaitingForNote(false);
          currentBeatRef.current = Math.max(
            currentBeatRef.current,
            target.startBeat
          );
          setCurrentBeat(currentBeatRef.current);

          const nextIdx = currentNoteIndexRef.current + 1;
          currentNoteIndexRef.current = nextIdx;
          setCurrentNoteIndex(nextIdx);
          pulseSprite();

          if (nextIdx >= song.notes.length) {
            finishSong();
          } else {
            const upcoming = song.notes[nextIdx];
            const cheer = POSITIVE_PHRASES[target.id % POSITIVE_PHRASES.length];
            setBannerMessage(
              `${cheer} Next: ${friendlyNoteLabel(upcoming.midiNote)}`
            );
          }
        } else {
          setBannerMessage(
            `Nice try! Look for the glowing ${friendlyNoteLabel(target.midiNote)} key ✨`
          );
        }
      } else {
        // Keep Going: generous ±0.75 beat window
        const matched = song.notes.find(
          (note) =>
            !completedNoteIdsRef.current.has(note.id) &&
            Math.abs(note.startBeat - currentBeatRef.current) <= 0.75 &&
            MusicalPalette.matches(midiNote, note.midiNote, forgiving)
        );
        if (matched) {
          const nextDone = new Set(completedNoteIdsRef.current);
          nextDone.add(matched.id);
          completedNoteIdsRef.current = nextDone;
          setCompletedNoteIds(nextDone);
          pulseSprite();
          setBannerMessage(
            POSITIVE_PHRASES[matched.id % POSITIVE_PHRASES.length]
          );
        }
      }
    },
    [finishSong, pulseSprite, resetSongPositionToStart, stopPreview]
  );

  // Incoming acoustic mic signal
  useEffect(() => {
    if (!micSignal || micSignal.seq === lastMicSeqRef.current) return;
    lastMicSeqRef.current = micSignal.seq;
    evaluatePlayedNote(micSignal.midiNote, true);
  }, [evaluatePlayedNote, micSignal]);

  const handleKeyboardNoteOn = useCallback(
    (midiNote: number, velocity: number) => {
      void audioEngine.unlock();
      onUserKeyTap?.();
      audioEngine.noteOn('synthUnicorn', midiNote, velocity, 'funkyPiano');
      setPressedNotes((prev) => new Set(prev).add(midiNote));
      evaluatePlayedNote(midiNote, false);
    },
    [audioEngine, evaluatePlayedNote, onUserKeyTap]
  );

  const handleKeyboardNoteOff = useCallback(
    (midiNote: number) => {
      audioEngine.noteOff('synthUnicorn', midiNote);
      setPressedNotes((prev) => {
        if (!prev.has(midiNote)) return prev;
        const next = new Set(prev);
        next.delete(midiNote);
        return next;
      });
    },
    [audioEngine]
  );

  // Cleanup preview/audio timers on unmount
  useEffect(() => {
    return () => {
      stopPreview();
      if (spriteTimerRef.current !== null) {
        window.clearTimeout(spriteTimerRef.current);
      }
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (exportToastTimerRef.current !== null) {
        window.clearTimeout(exportToastTimerRef.current);
      }
    };
  }, [stopPreview]);

  const handleOpenCreateSong = useCallback(() => {
    stopPreview();
    isPlayingRef.current = false;
    setIsPlaying(false);
    setEditingSong(null);
    setCreatorOpen(true);
  }, [stopPreview]);

  const handleOpenEditSong = useCallback(
    (song: PracticeSong) => {
      stopPreview();
      isPlayingRef.current = false;
      setIsPlaying(false);
      setEditingSong(song);
      setCreatorOpen(true);
    },
    [stopPreview]
  );

  const handleSaveCustomSong = useCallback(
    async (song: PracticeSong) => {
      const saved = await saveCustomPracticeSong(song);
      setCustomSongs((prev) => {
        const exists = prev.some((s) => s.id === saved.id);
        return exists
          ? prev.map((s) => (s.id === saved.id ? saved : s))
          : [...prev, saved];
      });
      setSelectedSong(saved);
      songRef.current = saved;
      resetSong(saved);
      if (songFilter !== 'all' && songFilter !== 'custom' && songFilter !== saved.difficulty) {
        setSongFilter('all');
      }
    },
    [resetSong, songFilter]
  );

  const handleExportCustomSong = useCallback((song: PracticeSong) => {
    const json = exportPracticeSongJson(song);
    const filename = slugifySongFilename(song.title);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);

    setExportToast(`Exported ${filename}!`);
    if (exportToastTimerRef.current !== null) {
      window.clearTimeout(exportToastTimerRef.current);
    }
    exportToastTimerRef.current = window.setTimeout(() => {
      setExportToast(null);
      exportToastTimerRef.current = null;
    }, 3500);
  }, []);

  const handleDeleteCustomSong = useCallback(
    async (song: PracticeSong) => {
      await deleteCustomPracticeSong(song.id);
      setCustomSongs((prev) => prev.filter((s) => s.id !== song.id));
      if (songRef.current.id === song.id) {
        handleSelectSong(PRACTICE_SONGS[0]);
      }
      setUndoDeletedSong(song);
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      undoTimerRef.current = window.setTimeout(() => {
        setUndoDeletedSong(null);
        undoTimerRef.current = null;
      }, 8000);
    },
    [handleSelectSong]
  );

  const handleUndoDeleteSong = useCallback(async () => {
    const toRestore = undoDeletedSong;
    if (!toRestore) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoDeletedSong(null);
    const restored = await saveCustomPracticeSong(toRestore);
    setCustomSongs((prev) =>
      prev.some((s) => s.id === restored.id) ? prev : [...prev, restored]
    );
    handleSelectSong(restored);
  }, [handleSelectSong, undoDeletedSong]);

  const currentTargetNote = !isCompleted
    ? (selectedSong.notes[currentNoteIndex] ?? null)
    : null;

  const targetKeys = useMemo(() => {
    const set = new Set<number>();
    if (previewActiveNote !== null) {
      set.add(previewActiveNote);
    } else if (currentTargetNote) {
      set.add(currentTargetNote.midiNote);
    }
    return set;
  }, [currentTargetNote, previewActiveNote]);

  const activeKeys = useMemo(() => {
    const set = new Set<number>(pressedNotes);
    if (previewActiveNote !== null) {
      set.add(previewActiveNote);
    }
    return set;
  }, [pressedNotes, previewActiveNote]);

  const fingerMap = useMemo(() => {
    if (!currentTargetNote) return {};
    return { [currentTargetNote.midiNote]: currentTargetNote.finger };
  }, [currentTargetNote]);

  const bandMate = BandMemberMeta[selectedSong.bandMate];
  const progressPercent =
    selectedSong.notes.length > 0
      ? Math.round((completedNoteIds.size / selectedSong.notes.length) * 100)
      : 0;

  const handleNextSong = useCallback(() => {
    const idx = allSongs.findIndex((s) => s.id === selectedSong.id);
    const nextSong = allSongs[(idx + 1) % allSongs.length] ?? PRACTICE_SONGS[0];
    handleSelectSong(nextSong);
  }, [allSongs, handleSelectSong, selectedSong.id]);

  // Visible falling notes inside the lookahead window
  const visibleHighwayNotes = useMemo(() => {
    return selectedSong.notes.filter((n) => {
      const beatsUntil = n.startBeat - currentBeat;
      return beatsUntil <= LOOKAHEAD_BEATS + 0.5 && beatsUntil + n.durationBeats >= -1.2;
    });
  }, [currentBeat, selectedSong.notes]);

  return (
    <div className="sc-wrap">
      {/* Difficulty Filter Pills + Add Song Button */}
      <div className="sc-library-bar">
        <div
          className="sc-filter-pills"
          role="radiogroup"
          aria-label="Filter practice songs"
        >
          {(
            [
              { id: 'all', label: `All (${allSongs.length})` },
              { id: 'starter', label: '★ Starter' },
              { id: 'groovy', label: '★★ Groovy' },
              { id: 'superstar', label: '★★★ Superstar' },
              {
                id: 'custom',
                label:
                  customSongs.length > 0
                    ? `✨ My Songs (${customSongs.length})`
                    : '✨ My Songs',
              },
            ] as const
          ).map((item) => {
            const active = songFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`sc-filter-pill${active ? ' is-active' : ''}`}
                onClick={() => setSongFilter(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="pr-btn pr-btn-sm pr-btn-glow sc-add-song-btn"
          onClick={handleOpenCreateSong}
        >
          ➕ Add Song
        </button>
      </div>

      {/* Undo Delete / Export Toast */}
      {(undoDeletedSong || exportToast) && (
        <div className="sc-toast-bar" role="status">
          {undoDeletedSong ? (
            <>
              <span>Deleted “{undoDeletedSong.title}”.</span>
              <button
                type="button"
                className="sc-toast-undo-btn"
                onClick={() => void handleUndoDeleteSong()}
              >
                ↩ Undo
              </button>
            </>
          ) : (
            <span>✅ {exportToast}</span>
          )}
        </div>
      )}

      {/* 16+ Built-In & Custom Song Picker Strip */}
      <div className="sc-song-strip" role="listbox" aria-label="Practice Songs">
        {filteredSongs.length === 0 ? (
          <div className="sc-empty-custom">
            <span>No custom songs yet! Create one by tapping keys, typing notes, or importing a MIDI file.</span>
            <button
              type="button"
              className="pr-btn pr-btn-sm pr-btn-glow"
              onClick={handleOpenCreateSong}
            >
              ➕ Create Your First Song
            </button>
          </div>
        ) : (
          filteredSongs.map((song) => {
            const isSelected = song.id === selectedSong.id;
            const diff = SongDifficultyMeta[song.difficulty];
            const mate = BandMemberMeta[song.bandMate];
            const done = completedSongIds.has(song.id);

            return (
              <div
                key={song.id}
                className={`sc-song-card${isSelected ? ' is-selected' : ''}${
                  song.isCustom ? ' is-custom' : ''
                }`}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className="sc-song-select-btn"
                  onClick={() => handleSelectSong(song)}
                >
                  <img
                    src={mate.spriteUrl}
                    alt={mate.displayName}
                    className="sc-song-sprite"
                  />
                  <div className="sc-song-meta">
                    <span className="sc-song-title">
                      {song.emoji} {song.title} {done ? '⭐' : ''}
                    </span>
                    <span className="sc-song-diff">
                      {diff.starsText} {diff.label}
                      {song.isCustom && (
                        <span className="sc-custom-tag">✨ Custom</span>
                      )}
                    </span>
                  </div>
                </button>

                {song.isCustom && (
                  <div className="sc-custom-actions">
                    <button
                      type="button"
                      className="sc-icon-btn"
                      onClick={() => handleOpenEditSong(song)}
                      aria-label={`Edit ${song.title}`}
                      title="Edit song"
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      className="sc-icon-btn"
                      onClick={() => handleExportCustomSong(song)}
                      aria-label={`Export ${song.title} as JSON`}
                      title="Export .json"
                    >
                      ⤓
                    </button>
                    <button
                      type="button"
                      className="sc-icon-btn sc-icon-btn--danger"
                      onClick={() => void handleDeleteCustomSong(song)}
                      aria-label={`Delete ${song.title}`}
                      title="Delete song"
                    >
                      🗑️
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Mode, Transport & Speed Controls */}
      <div className="sc-controls">
        <div className="sc-controls-group">
          <button
            type="button"
            className="pr-btn pr-btn-sm pr-btn-accent"
            onClick={handleTogglePlay}
          >
            {isPlaying ? '⏸ Pause' : isCompleted ? '🔁 Play Again' : '▶ Play'}
          </button>

          <button
            type="button"
            className="pr-btn pr-btn-sm"
            onClick={() => resetSong(selectedSong)}
            title="Restart song from note 1"
          >
            ↺ Restart
          </button>

          <button
            type="button"
            className={`pr-btn pr-btn-sm${isPreviewing ? ' pr-btn-positive is-active' : ''}`}
            onClick={handleTogglePreview}
          >
            {isPreviewing ? '⏹ Stop Demo' : '🔊 Hear Song'}
          </button>
        </div>

        <div className="sc-controls-group">
          <div className="sc-seg-pill" role="radiogroup" aria-label="Practice Mode">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'waitForMe'}
              className={`sc-seg-btn${mode === 'waitForMe' ? ' is-active' : ''}`}
              onClick={() => handleSwitchMode('waitForMe')}
            >
              ✋ Wait for Me
            </button>
              <button
              type="button"
              role="radio"
              aria-checked={mode === 'jamFlow'}
              className={`sc-seg-btn${mode === 'jamFlow' ? ' is-active' : ''}`}
              onClick={() => handleSwitchMode('jamFlow')}
            >
              🌊 Keep Going
            </button>
          </div>

          <div className="sc-speed-box" role="radiogroup" aria-label="Song speed">
            <span className="sc-speed-icon" aria-hidden="true" title="Slower">
              🐢
            </span>
            {SPEED_PRESETS.map((preset) => {
              const active = Math.abs(speedMultiplier - preset) < 0.05;
              return (
                <button
                  key={preset}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`sc-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => setSpeedMultiplier(preset)}
                >
                  {preset.toFixed(1)}x
                </button>
              );
            })}
            <span className="sc-speed-icon" aria-hidden="true" title="Faster">
              🐇
            </span>
          </div>
        </div>
      </div>

      {/* Falling Rainbow Note Highway Stage */}
      <div className="sc-stage">
        <div className="sc-stage-hud">
          <img
            src={bandMate.spriteUrl}
            alt={bandMate.displayName}
            className={`sc-hud-sprite${spriteExcited || isCompleted ? ' is-excited' : ''}`}
          />

          <div className="sc-hud-center">
            <div className="sc-hud-row">
              <span className="sc-banner-msg">{bannerMessage}</span>
              <span className="sc-counter-pill">
                {completedNoteIds.size} / {selectedSong.notes.length}
              </span>
            </div>
            <div className="sc-progress-track">
              <div
                className="sc-progress-fill"
                style={{ width: `${Math.max(4, progressPercent)}%` }}
              />
            </div>
          </div>

          {currentTargetNote && currentTargetNote.lyric.trim().length > 0 && (
            <div className="sc-lyric-bubble" aria-live="polite">
              “{currentTargetNote.lyric}”
            </div>
          )}
        </div>

        <div className="sc-highway" aria-label="Falling rainbow note highway">
          <div className="sc-lane-guides">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="sc-lane-col" />
            ))}
          </div>

          <div className="sc-hit-line" />

          {visibleHighwayNotes.map((note) => {
            const beatsUntil = note.startBeat - currentBeat;
            const bottomY =
              HIT_LINE_PERCENT - (beatsUntil / LOOKAHEAD_BEATS) * HIT_LINE_PERCENT;
            const heightPct = Math.max(
              15,
              Math.min(44, (note.durationBeats / LOOKAHEAD_BEATS) * HIT_LINE_PERCENT)
            );
            const leftPct =
              normalizedKeyCenterX(note.midiNote, 60, 'oneOctave') * 100;
            const color = MusicalPalette.color(note.midiNote);
            const isBlack = MusicalPalette.isBlackKey(note.midiNote);
            const isHit = completedNoteIds.has(note.id);
            const isTarget = currentTargetNote?.id === note.id;

            return (
              <div
                key={note.id}
                className={`sc-falling-note${isTarget ? ' is-target' : ''}${
                  isHit ? ' is-hit' : ''
                }${isBlack ? ' is-black-note' : ''}`}
                style={{
                  left: `${leftPct.toFixed(2)}%`,
                  top: `${bottomY.toFixed(2)}%`,
                  height: `${heightPct.toFixed(1)}%`,
                  background: color,
                }}
              >
                {showFingerNumbers && (
                  <span className="sc-falling-finger">{note.finger}</span>
                )}
                <span className="sc-falling-letter">
                  {friendlyNoteLabel(note.midiNote)}
                </span>
              </div>
            );
          })}
        </div>

        {/* Celebratory Finish Screen */}
        {isCompleted && (
          <div className="pr-finish-overlay" role="dialog" aria-label="Song complete">
            <img
              src={bandMate.spriteUrl}
              alt={bandMate.displayName}
              className="pr-finish-sprite"
            />
            <h3 className="pr-finish-title">
              🎉 Woohoo! You Rocked {selectedSong.title}!
            </h3>
            <p className="pr-finish-sub">
              ⭐⭐⭐ {completedNoteIds.size} of {selectedSong.notes.length} notes
              played with {bandMate.displayName}!
            </p>
            <div className="pr-finish-actions">
              <button
                type="button"
                className="pr-btn pr-btn-glow"
                onClick={() => {
                  resetSong(selectedSong);
                  handleTogglePlay();
                }}
              >
                🔁 Play Again
              </button>
              <button
                type="button"
                className="pr-btn pr-btn-positive"
                onClick={handleNextSong}
              >
                ⏭ Next Song
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Connected Rainbow Practice Keyboard */}
      <PracticeKeyboard
        vibe={vibe}
        activeNotes={activeKeys}
        targetNotes={targetKeys}
        fingerMap={fingerMap}
        showFingerNumbers={showFingerNumbers}
        enableComputerKeyboard={!creatorOpen}
        onNoteOn={handleKeyboardNoteOn}
        onNoteOff={handleKeyboardNoteOff}
      />

      {/* Custom Song Maker & MIDI / JSON Importer Modal */}
      <SongCreatorModal
        isOpen={creatorOpen}
        vibe={vibe}
        audioEngine={audioEngine}
        initialSong={editingSong}
        onClose={() => {
          setCreatorOpen(false);
          setEditingSong(null);
        }}
        onSave={handleSaveCustomSong}
      />
    </div>
  );
}
