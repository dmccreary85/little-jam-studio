import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from 'react';
import type { IStudioAudioEngine } from '../../core/audioContract';
import { ALL_BAND_MEMBERS, BandMemberMeta } from '../../core/models';
import { SongDifficultyMeta } from '../../core/practiceSongs';
import {
  autoFingerForMidi,
  buildAiSongPrompt,
  MAX_IMPORTED_NOTES,
  parseImportedSongText,
  parseMidiFileToSongNotes,
  parseNoteTextToSongNotes,
  parsePracticeSongJson,
  QUICK_NOTE_EXAMPLES,
  songNotesToLyricsText,
  songNotesToNoteText,
} from '../../core/songImporter';
import { MusicalPalette } from '../../core/theme';
import type {
  BandMember,
  BandVibe,
  PracticeSong,
  PracticeSongNote,
  SongDifficulty,
} from '../../core/types';
import { PracticeKeyboard } from './PracticeKeyboard';

export interface SongCreatorModalProps {
  isOpen: boolean;
  vibe: BandVibe;
  audioEngine: IStudioAudioEngine;
  initialSong?: PracticeSong | null;
  onClose: () => void;
  onSave: (song: PracticeSong) => Promise<void> | void;
}

type CreatorTab = 'tapKeys' | 'quickNotes' | 'importFile';

const EMOJI_CHOICES = ['🎵', '🌟', '🦕', '🎸', '🦄', '🚀', '🌈', '🎂'] as const;
const DIFFICULTY_CHOICES: readonly SongDifficulty[] = [
  'starter',
  'groovy',
  'superstar',
];
const DURATION_CHOICES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.5, label: 'Short ½' },
  { value: 1.0, label: 'Normal 1' },
  { value: 2.0, label: 'Long 2' },
];

const BPM_MIN = 70;
const BPM_MAX = 130;

function friendlyNoteName(midiNote: number): string {
  if (midiNote === 70) return 'B♭';
  if (midiNote === 72) return 'C5';
  return MusicalPalette.noteLetter(midiNote);
}

function durationBadge(beats: number): string {
  if (Math.abs(beats - 0.25) < 0.01) return '¼';
  if (Math.abs(beats - 0.5) < 0.01) return '½';
  if (Math.abs(beats - 0.75) < 0.01) return '¾';
  if (Math.abs(beats - 1.5) < 0.01) return '1½';
  if (Number.isInteger(beats)) return String(beats);
  return beats.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function computeEndBeat(notes: readonly PracticeSongNote[]): number {
  let maxEnd = 0;
  for (const n of notes) {
    const end = n.startBeat + n.durationBeats;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

async function readFileAsTextSafe(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () =>
      reject(reader.error ?? new Error('Could not read file'));
    reader.readAsText(file);
  });
}

async function readFileAsArrayBufferSafe(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () =>
      reject(reader.error ?? new Error('Could not read file'));
    reader.readAsArrayBuffer(file);
  });
}

function stripFileExtension(name: string): string {
  return name.replace(/\.(midi?|json)$/i, '').replace(/[_-]+/g, ' ').trim();
}

export function SongCreatorModal({
  isOpen,
  vibe,
  audioEngine,
  initialSong,
  onClose,
  onSave,
}: SongCreatorModalProps) {
  const [activeTab, setActiveTab] = useState<CreatorTab>('tapKeys');
  const [title, setTitle] = useState<string>('');
  const [emoji, setEmoji] = useState<string>('🎵');
  const [bandMate, setBandMate] = useState<BandMember>('synthUnicorn');
  const [difficulty, setDifficulty] = useState<SongDifficulty>('starter');
  const [baseBpm, setBaseBpm] = useState<number>(96);

  const [tapDuration, setTapDuration] = useState<number>(1.0);
  const [notes, setNotes] = useState<PracticeSongNote[]>([]);
  const [cursorBeat, setCursorBeat] = useState<number>(0);

  const [quickNoteText, setQuickNoteText] = useState<string>('');
  const [quickLyricsText, setQuickLyricsText] = useState<string>('');
  const [quickWarnings, setQuickWarnings] = useState<string[]>([]);

  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [aiSongIdea, setAiSongIdea] = useState<string>('');
  const [aiPasteText, setAiPasteText] = useState<string>('');
  const [promptCopied, setPromptCopied] = useState<boolean>(false);

  const [pressedNotes, setPressedNotes] = useState<Set<number>>(
    () => new Set()
  );
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [previewActiveNote, setPreviewActiveNote] = useState<number | null>(
    null
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const previewTimersRef = useRef<number[]>([]);
  const previewRunIdRef = useRef<number>(0);
  const previewSoundingRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const stopPreview = useCallback(() => {
    previewRunIdRef.current += 1;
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

  // Populate fields whenever modal opens or target song changes
  useEffect(() => {
    if (!isOpen) {
      stopPreview();
      return;
    }

    if (initialSong) {
      const clonedNotes = initialSong.notes.map((n, idx) => ({
        ...n,
        id: idx,
      }));
      setTitle(initialSong.title);
      setEmoji(initialSong.emoji || '🎵');
      setBandMate(initialSong.bandMate);
      setDifficulty(initialSong.difficulty);
      setBaseBpm(Math.min(BPM_MAX, Math.max(BPM_MIN, initialSong.baseBpm)));
      setNotes(clonedNotes);
      setCursorBeat(computeEndBeat(clonedNotes));
      setQuickNoteText(songNotesToNoteText(clonedNotes));
      setQuickLyricsText(songNotesToLyricsText(clonedNotes));
    } else {
      setTitle('');
      setEmoji('🎵');
      setBandMate('synthUnicorn');
      setDifficulty('starter');
      setBaseBpm(96);
      setNotes([]);
      setCursorBeat(0);
      setQuickNoteText('');
      setQuickLyricsText('');
    }
    setActiveTab('tapKeys');
    setTapDuration(1.0);
    setQuickWarnings([]);
    setImportNotice(null);
    setImportWarnings([]);
    setImportError(null);
    setAiSongIdea('');
    setAiPasteText('');
    setPromptCopied(false);
    setPressedNotes(new Set());
    setIsSaving(false);
  }, [initialSong, isOpen, stopPreview]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopPreview();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, stopPreview]);

  useEffect(() => {
    return () => {
      stopPreview();
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, [stopPreview]);

  const handleTabChange = useCallback(
    (nextTab: CreatorTab) => {
      stopPreview();
      if (nextTab === 'quickNotes' && activeTab !== 'quickNotes') {
        setQuickNoteText(songNotesToNoteText(notes));
        setQuickLyricsText(songNotesToLyricsText(notes));
        setQuickWarnings([]);
      }
      setActiveTab(nextTab);
    },
    [activeTab, notes, stopPreview]
  );

  // Tap Keys tab handlers
  const handleKeyboardNoteOn = useCallback(
    (midiNote: number, velocity: number) => {
      void audioEngine.unlock();
      audioEngine.noteOn('synthUnicorn', midiNote, velocity, 'funkyPiano', {
        bypassMixer: true,
      });
      setPressedNotes((prev) => new Set(prev).add(midiNote));

      setNotes((prev) => {
        if (prev.length >= MAX_IMPORTED_NOTES) return prev;
        const startBeat = Math.max(cursorBeat, computeEndBeat(prev));
        const nextNote: PracticeSongNote = {
          id: prev.length,
          midiNote,
          startBeat: Math.round(startBeat * 4) / 4,
          durationBeats: tapDuration,
          lyric: '',
          finger: autoFingerForMidi(midiNote),
        };
        const nextList = [...prev, nextNote];
        setCursorBeat(nextNote.startBeat + nextNote.durationBeats);
        return nextList;
      });
    },
    [audioEngine, cursorBeat, tapDuration]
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

  const handleAddRest = useCallback(() => {
    setCursorBeat((prev) => Math.round((prev + tapDuration) * 4) / 4);
  }, [tapDuration]);

  const handleUndoNote = useCallback(() => {
    setNotes((prev) => {
      if (prev.length === 0) return prev;
      const trimmed = prev.slice(0, -1);
      setCursorBeat(computeEndBeat(trimmed));
      return trimmed;
    });
  }, []);

  const handleClearNotes = useCallback(() => {
    stopPreview();
    setNotes([]);
    setCursorBeat(0);
    setQuickNoteText('');
    setQuickLyricsText('');
    setQuickWarnings([]);
  }, [stopPreview]);

  const handleRemoveNoteAt = useCallback((indexToRemove: number) => {
    setNotes((prev) => {
      const target = prev[indexToRemove];
      if (!target) return prev;
      const shift = target.durationBeats;
      const next = prev
        .filter((_, idx) => idx !== indexToRemove)
        .map((n, idx) => ({
          ...n,
          id: idx,
          startBeat:
            idx >= indexToRemove
              ? Math.max(0, Math.round((n.startBeat - shift) * 4) / 4)
              : n.startBeat,
        }));
      setCursorBeat(computeEndBeat(next));
      return next;
    });
  }, []);

  const handleUpdateNoteLyric = useCallback((index: number, lyric: string) => {
    setNotes((prev) =>
      prev.map((n, idx) => (idx === index ? { ...n, lyric } : n))
    );
  }, []);

  // Quick Notes tab handlers
  const syncQuickNotes = useCallback((nextNotesStr: string, nextLyricsStr: string) => {
    setQuickNoteText(nextNotesStr);
    setQuickLyricsText(nextLyricsStr);
    const parsed = parseNoteTextToSongNotes(nextNotesStr, nextLyricsStr);
    setNotes(parsed.notes);
    setCursorBeat(computeEndBeat(parsed.notes));
    setQuickWarnings(parsed.warnings);
  }, []);

  const handleLoadExample = useCallback(
    (exampleId: string) => {
      const example = QUICK_NOTE_EXAMPLES.find((ex) => ex.id === exampleId);
      if (!example) return;
      stopPreview();
      setTitle(example.title);
      setEmoji(example.emoji);
      setDifficulty(example.difficulty);
      setBaseBpm(example.baseBpm);
      setBandMate(example.bandMate);
      syncQuickNotes(example.noteText, example.lyricsText);
    },
    [stopPreview, syncQuickNotes]
  );

  const aiPromptText = useMemo(
    () => buildAiSongPrompt(aiSongIdea || title),
    [aiSongIdea, title]
  );

  const handleCopyAiPrompt = useCallback(async () => {
    let copied = false;
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(aiPromptText);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = aiPromptText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setPromptCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setPromptCopied(false);
        copiedTimerRef.current = null;
      }, 2600);
    } else {
      setImportError(
        'Could not copy automatically — open "Preview prompt" below to select and copy it.'
      );
    }
  }, [aiPromptText]);

  const loadPastedSongString = useCallback(
    (rawText: string) => {
      stopPreview();
      setImportError(null);
      setImportNotice(null);
      setImportWarnings([]);

      const result = parseImportedSongText(rawText);
      if (result.kind === 'error') {
        setImportError(result.error);
        return;
      }

      if (result.kind === 'json') {
        const imported = result.song;
        setTitle(imported.title);
        setEmoji(imported.emoji);
        setBandMate(imported.bandMate);
        setDifficulty(imported.difficulty);
        setBaseBpm(imported.baseBpm);
        setNotes(imported.notes);
        setCursorBeat(computeEndBeat(imported.notes));
        setQuickNoteText(songNotesToNoteText(imported.notes));
        setQuickLyricsText(songNotesToLyricsText(imported.notes));
        setImportNotice(
          `Loaded "${imported.title}" (${imported.notes.length} notes, ${imported.baseBpm} BPM)! Tap Hear Tune or Save & Play.`
        );
        return;
      }

      setNotes(result.notes);
      setCursorBeat(computeEndBeat(result.notes));
      setQuickNoteText(songNotesToNoteText(result.notes));
      setQuickLyricsText('');
      setImportWarnings(result.warnings);
      setImportNotice(
        `Loaded ${result.notes.length} pasted notes! Give your song a name above, then tap Hear Tune or Save & Play.`
      );
    },
    [stopPreview]
  );

  const handlePasteFromClipboard = useCallback(async () => {
    setImportError(null);
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.readText === 'function'
      ) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim().length > 0) {
          setAiPasteText(clip);
          loadPastedSongString(clip);
          return;
        }
      }
    } catch {
      // Clipboard read permission declined — let user paste directly into the box
    }
    setImportError(
      'Paste the AI reply into the box below, then tap Load Song.'
    );
  }, [loadPastedSongString]);

  // Import File tab handler
  const handleFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      stopPreview();
      setImportError(null);
      setImportNotice(null);
      setImportWarnings([]);

      try {
        const lowerName = file.name.toLowerCase();
        if (lowerName.endsWith('.json') || file.type === 'application/json') {
          const text = await readFileAsTextSafe(file);
          const imported = parsePracticeSongJson(text);
          if (!imported) {
            setImportError(
              'That JSON file does not look like a Little Jam Studio practice song.'
            );
            return;
          }
          setTitle(imported.title);
          setEmoji(imported.emoji);
          setBandMate(imported.bandMate);
          setDifficulty(imported.difficulty);
          setBaseBpm(imported.baseBpm);
          setNotes(imported.notes);
          setCursorBeat(computeEndBeat(imported.notes));
          setQuickNoteText(songNotesToNoteText(imported.notes));
          setQuickLyricsText(songNotesToLyricsText(imported.notes));
          setImportNotice(
            `Loaded "${imported.title}" (${imported.notes.length} notes, ${imported.baseBpm} BPM)! Preview below or tap Save & Play.`
          );
          return;
        }

        // Standard MIDI file (.mid / .midi)
        const buffer = await readFileAsArrayBufferSafe(file);
        const parsed = parseMidiFileToSongNotes(buffer);
        if (parsed.notes.length === 0) {
          setImportError(
            parsed.warnings[0] ?? 'Could not find a melody track in that MIDI file.'
          );
          return;
        }

        const resolvedTitle =
          parsed.title && parsed.title.trim().length > 0
            ? parsed.title.trim()
            : stripFileExtension(file.name) || 'Imported MIDI Tune';
        const resolvedBpm = parsed.baseBpm ?? 100;

        setTitle(resolvedTitle);
        setBaseBpm(resolvedBpm);
        setNotes(parsed.notes);
        setCursorBeat(computeEndBeat(parsed.notes));
        setQuickNoteText(songNotesToNoteText(parsed.notes));
        setQuickLyricsText('');
        setImportWarnings(parsed.warnings);
        setImportNotice(
          `Loaded ${parsed.notes.length} melody notes from "${file.name}" (${resolvedBpm} BPM)! Tap Hear Tune or Save & Play.`
        );
      } catch {
        setImportError(
          'Could not read that file. Please try a Standard MIDI (.mid) or Little Jam (.json) file.'
        );
      }
    },
    [stopPreview]
  );

  // Live audio preview ("Hear Tune")
  const handleTogglePreview = useCallback(() => {
    void audioEngine.unlock();
    if (isPreviewing) {
      stopPreview();
      return;
    }
    if (notes.length === 0) return;

    const bps = baseBpm / 60;
    const runId = ++previewRunIdRef.current;
    setIsPreviewing(true);

    let lastEndMs = 0;
    for (const note of notes) {
      const startMs = Math.max(0, Math.round((note.startBeat / bps) * 1000));
      const holdMs = Math.max(110, Math.round((note.durationBeats / bps) * 850));
      const endMs = startMs + holdMs;
      if (endMs > lastEndMs) lastEndMs = endMs;

      const tOn = window.setTimeout(() => {
        if (previewRunIdRef.current !== runId) return;
        previewSoundingRef.current = note.midiNote;
        setPreviewActiveNote(note.midiNote);
        audioEngine.noteOn('synthUnicorn', note.midiNote, 96, 'funkyPiano', {
          bypassMixer: true,
        });
      }, startMs);

      const tOff = window.setTimeout(() => {
        if (previewRunIdRef.current !== runId) return;
        audioEngine.noteOff('synthUnicorn', note.midiNote);
        if (previewSoundingRef.current === note.midiNote) {
          previewSoundingRef.current = null;
        }
        setPreviewActiveNote(null);
      }, endMs);

      previewTimersRef.current.push(tOn, tOff);
    }

    const tDone = window.setTimeout(() => {
      if (previewRunIdRef.current !== runId) return;
      setPreviewActiveNote(null);
      setIsPreviewing(false);
    }, lastEndMs + 120);

    previewTimersRef.current.push(tDone);
  }, [audioEngine, baseBpm, isPreviewing, notes, stopPreview]);

  const handleSaveSong = useCallback(async () => {
    if (notes.length === 0 || isSaving) return;
    stopPreview();
    setIsSaving(true);
    try {
      const cleanNotes = notes.map((n, idx) => ({
        ...n,
        id: idx,
        lyric: n.lyric.trim(),
      }));
      const totalBeats = Math.max(1.0, computeEndBeat(cleanNotes) + 1.0);
      const song: PracticeSong = {
        id:
          initialSong?.id ??
          `custom-song-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: title.trim() || 'My Custom Song',
        subtitle: `${cleanNotes.length} notes at ${baseBpm} BPM`,
        emoji: emoji || '🎵',
        difficulty,
        baseBpm,
        bandMate,
        notes: cleanNotes,
        totalBeats,
        isCustom: true,
      };
      await onSave(song);
      onClose();
    } finally {
      setIsSaving(false);
    }
  }, [
    bandMate,
    baseBpm,
    difficulty,
    emoji,
    initialSong?.id,
    isSaving,
    notes,
    onClose,
    onSave,
    stopPreview,
    title,
  ]);

  const activeKeys = useMemo(() => {
    const set = new Set<number>(pressedNotes);
    if (previewActiveNote !== null) set.add(previewActiveNote);
    return set;
  }, [pressedNotes, previewActiveNote]);

  const emptyTargets = useMemo(() => new Set<number>(), []);
  const totalBeatsDisplay = useMemo(
    () => Math.round(computeEndBeat(notes) * 4) / 4,
    [notes]
  );

  if (!isOpen) return null;

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={initialSong ? 'Edit Custom Song' : 'Create Custom Song'}
      onClick={() => {
        stopPreview();
        onClose();
      }}
    >
      <div
        className="studio-modal scm-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">{initialSong ? '✏️' : '🎹'}</span>
            <span>
              {initialSong ? 'Edit Custom Song' : 'Create or Import Song'}
            </span>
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
              onClose();
            }}
          >
            Close
          </button>
        </div>

        <div className="studio-modal__body scm-body">
          {/* Song Title, Emoji, Bandmate, Difficulty & Speed */}
          <div className="modal-section-card scm-meta-card">
            <div className="scm-meta-top">
              <div className="scm-field scm-field--grow">
                <label htmlFor="scm-title-input" className="scm-label">
                  Song Name
                </label>
                <input
                  id="scm-title-input"
                  type="text"
                  className="modal-text-input scm-title-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="My Awesome Song"
                  maxLength={60}
                />
              </div>

              <div className="scm-field">
                <span className="scm-label">Icon</span>
                <div
                  className="scm-emoji-row"
                  role="radiogroup"
                  aria-label="Song icon"
                >
                  {EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      role="radio"
                      aria-checked={emoji === em}
                      className={`scm-emoji-btn${emoji === em ? ' is-active' : ''}`}
                      onClick={() => setEmoji(em)}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="scm-meta-bottom">
              <div className="scm-field">
                <span className="scm-label">Bandmate</span>
                <div
                  className="scm-mate-row"
                  role="radiogroup"
                  aria-label="Choose bandmate"
                >
                  {ALL_BAND_MEMBERS.map((memberId) => {
                    const meta = BandMemberMeta[memberId];
                    const active = bandMate === memberId;
                    return (
                      <button
                        key={memberId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`scm-mate-btn${active ? ' is-active' : ''}`}
                        onClick={() => setBandMate(memberId)}
                        title={meta.displayName}
                      >
                        <img
                          src={meta.spriteUrl}
                          alt={meta.displayName}
                          className="scm-mate-sprite"
                        />
                        <span>{meta.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="scm-field">
                <span className="scm-label">Level</span>
                <div
                  className="scm-pill-group"
                  role="radiogroup"
                  aria-label="Song difficulty"
                >
                  {DIFFICULTY_CHOICES.map((diff) => {
                    const meta = SongDifficultyMeta[diff];
                    const active = difficulty === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`scm-choice-pill${active ? ' is-active' : ''}`}
                        onClick={() => setDifficulty(diff)}
                      >
                        {meta.starsText} {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="scm-field">
                <span className="scm-label">Speed</span>
                <div className="scm-bpm-stepper" role="group" aria-label="Song BPM">
                  <button
                    type="button"
                    className="scm-bpm-btn"
                    onClick={() =>
                      setBaseBpm((prev) => Math.max(BPM_MIN, prev - 5))
                    }
                    disabled={baseBpm <= BPM_MIN}
                    aria-label="Slower BPM"
                  >
                    🐢 −
                  </button>
                  <span className="scm-bpm-val">{baseBpm} BPM</span>
                  <button
                    type="button"
                    className="scm-bpm-btn"
                    onClick={() =>
                      setBaseBpm((prev) => Math.min(BPM_MAX, prev + 5))
                    }
                    disabled={baseBpm >= BPM_MAX}
                    aria-label="Faster BPM"
                  >
                    + 🐇
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 3 Input Mode Tabs */}
          <div className="scm-tabs" role="tablist" aria-label="Song input method">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tapKeys'}
              className={`scm-tab-btn${activeTab === 'tapKeys' ? ' is-active' : ''}`}
              onClick={() => handleTabChange('tapKeys')}
            >
              🎹 Tap Keys
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quickNotes'}
              className={`scm-tab-btn${activeTab === 'quickNotes' ? ' is-active' : ''}`}
              onClick={() => handleTabChange('quickNotes')}
            >
              ✍️ Quick Notes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'importFile'}
              className={`scm-tab-btn${activeTab === 'importFile' ? ' is-active' : ''}`}
              onClick={() => handleTabChange('importFile')}
            >
              ✨ AI &amp; Import
            </button>
          </div>

          {/* Tab 1: Tap Keys */}
          {activeTab === 'tapKeys' && (
            <div className="modal-section-card scm-panel">
              <div className="scm-tap-toolbar">
                <div
                  className="scm-pill-group"
                  role="radiogroup"
                  aria-label="Note length"
                >
                  {DURATION_CHOICES.map((d) => {
                    const active = Math.abs(tapDuration - d.value) < 0.05;
                    return (
                      <button
                        key={d.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`scm-choice-pill${active ? ' is-active' : ''}`}
                        onClick={() => setTapDuration(d.value)}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>

                <div className="scm-tap-actions">
                  <button
                    type="button"
                    className="scm-mini-btn"
                    onClick={handleAddRest}
                    title="Leave a silent beat before the next note"
                  >
                    ⏸ + Rest
                  </button>
                  <button
                    type="button"
                    className="scm-mini-btn"
                    onClick={handleUndoNote}
                    disabled={notes.length === 0}
                  >
                    ↩ Undo
                  </button>
                  <button
                    type="button"
                    className="scm-mini-btn scm-mini-btn--danger"
                    onClick={handleClearNotes}
                    disabled={notes.length === 0}
                  >
                    🗑️ Clear
                  </button>
                </div>
              </div>

              <div className="scm-keyboard-box">
                <PracticeKeyboard
                  vibe={vibe}
                  activeNotes={activeKeys}
                  targetNotes={emptyTargets}
                  showFingerNumbers={false}
                  enableComputerKeyboard={activeTab === 'tapKeys'}
                  onNoteOn={handleKeyboardNoteOn}
                  onNoteOff={handleKeyboardNoteOff}
                />
              </div>

              {/* Removable colour-coded note pills with optional inline lyrics */}
              <div className="scm-note-strip-wrap">
                {notes.length === 0 ? (
                  <p className="scm-empty-hint">
                    Tap the rainbow keys above (or press A to K) to build your
                    melody!
                  </p>
                ) : (
                  <div
                    className="scm-note-strip"
                    aria-label="Added melody notes"
                  >
                    {notes.map((note, idx) => (
                      <div
                        key={`${idx}-${note.midiNote}-${note.startBeat}`}
                        className="scm-note-pill"
                        style={
                          {
                            '--pill-color': MusicalPalette.color(note.midiNote),
                          } as CSSProperties
                        }
                      >
                        <div className="scm-note-pill__top">
                          <span className="scm-note-pill__name">
                            {friendlyNoteName(note.midiNote)}
                          </span>
                          <span className="scm-note-pill__dur">
                            {durationBadge(note.durationBeats)}
                          </span>
                          <button
                            type="button"
                            className="scm-note-pill__del"
                            onClick={() => handleRemoveNoteAt(idx)}
                            aria-label={`Remove note ${idx + 1}`}
                          >
                            ×
                          </button>
                        </div>
                        <input
                          type="text"
                          className="scm-pill-lyric"
                          value={note.lyric}
                          onChange={(e) =>
                            handleUpdateNoteLyric(idx, e.target.value)
                          }
                          placeholder="lyric"
                          aria-label={`Lyric for note ${idx + 1}`}
                          maxLength={14}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Quick Notes */}
          {activeTab === 'quickNotes' && (
            <div className="modal-section-card scm-panel">
              <div className="scm-examples-bar">
                <span className="scm-label">Try an example:</span>
                <div className="scm-examples-btns">
                  {QUICK_NOTE_EXAMPLES.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="scm-mini-btn"
                      onClick={() => handleLoadExample(ex.id)}
                    >
                      {ex.emoji} {ex.title}
                    </button>
                  ))}
                </div>
              </div>

              <div className="scm-field">
                <label htmlFor="scm-quick-notes" className="scm-label">
                  Notes (C D E F G A B, # or b, C5 for High C, G2 or A0.5 for
                  length, R for rest, | for bars)
                </label>
                <textarea
                  id="scm-quick-notes"
                  className="scm-textarea"
                  rows={4}
                  value={quickNoteText}
                  onChange={(e) =>
                    syncQuickNotes(e.target.value, quickLyricsText)
                  }
                  placeholder="C D E C | C D E C | E F G2 | E F G2"
                />
              </div>

              <div className="scm-field">
                <label htmlFor="scm-quick-lyrics" className="scm-label">
                  Lyrics (optional, one word or syllable per note)
                </label>
                <input
                  id="scm-quick-lyrics"
                  type="text"
                  className="modal-text-input scm-lyrics-input"
                  value={quickLyricsText}
                  onChange={(e) =>
                    syncQuickNotes(quickNoteText, e.target.value)
                  }
                  placeholder="Twin- kle twin- kle lit- tle star!"
                />
              </div>

              {quickWarnings.length > 0 && (
                <div className="scm-warn-box" role="status">
                  ⚠️ {quickWarnings.slice(0, 3).join(' ')}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Ask Any AI + Import File (.mid / .midi / .json) */}
          {activeTab === 'importFile' && (
            <div className="modal-section-card scm-panel">
              {/* Ask Any AI Card */}
              <div className="scm-ai-card">
                <div className="scm-ai-head">
                  <span className="scm-ai-icon" aria-hidden="true">
                    🤖
                  </span>
                  <div className="scm-ai-copy">
                    <strong>Ask Any AI to Write Any Song</strong>
                    <p>
                      Type a song name (like <em>Bluey Theme</em> or{' '}
                      <em>Let It Go</em>), copy this prompt into ChatGPT,
                      Gemini, or Claude, then paste the reply below!
                    </p>
                  </div>
                </div>

                <div className="scm-ai-row">
                  <input
                    type="text"
                    className="modal-text-input scm-ai-song-input"
                    value={aiSongIdea}
                    onChange={(e) => setAiSongIdea(e.target.value)}
                    placeholder={
                      title.trim()
                        ? `Using "${title.trim()}" (or type another song)`
                        : 'What song? e.g. Bluey Theme, Baby Shark, Mario...'
                    }
                    aria-label="Song to ask your AI for"
                    maxLength={80}
                  />
                  <button
                    type="button"
                    className="chunky-btn chunky-btn--sm"
                    style={{
                      ['--btn-fill' as string]: promptCopied
                        ? '#4ADE80'
                        : '#FEF08A',
                      ['--btn-fg' as string]: '#1E2338',
                    }}
                    onClick={() => void handleCopyAiPrompt()}
                  >
                    {promptCopied ? '✅ Prompt Copied!' : '📋 Copy AI Prompt'}
                  </button>
                </div>

                <details className="scm-prompt-details">
                  <summary className="scm-prompt-summary">
                    Preview prompt text
                  </summary>
                  <pre className="scm-prompt-pre">{aiPromptText}</pre>
                </details>

                <div className="scm-field">
                  <label htmlFor="scm-ai-paste" className="scm-label">
                    Paste AI Reply (JSON or Quick Notes)
                  </label>
                  <textarea
                    id="scm-ai-paste"
                    className="scm-textarea scm-ai-paste-box"
                    rows={4}
                    value={aiPasteText}
                    onChange={(e) => setAiPasteText(e.target.value)}
                    placeholder='Paste the JSON (or C D E F G notes) from ChatGPT, Gemini, or Claude here...'
                  />
                  <div className="scm-ai-paste-actions">
                    <button
                      type="button"
                      className="scm-mini-btn"
                      onClick={() => void handlePasteFromClipboard()}
                    >
                      📋 Paste &amp; Load
                    </button>
                    <button
                      type="button"
                      className="chunky-btn chunky-btn--sm"
                      style={{
                        ['--btn-fill' as string]: '#C4B5FD',
                        ['--btn-fg' as string]: '#1E2338',
                      }}
                      disabled={aiPasteText.trim().length === 0}
                      onClick={() => loadPastedSongString(aiPasteText)}
                    >
                      ✨ Load Pasted Song
                    </button>
                  </div>
                </div>
              </div>

              {importNotice && (
                <div className="deck-status-pill deck-status-pill--good">
                  ✅ {importNotice}
                </div>
              )}

              {importWarnings.length > 0 && (
                <div className="scm-warn-box" role="status">
                  ℹ️ {importWarnings.join(' ')}
                </div>
              )}

              {importError && (
                <div className="sampler-badge sampler-badge--error">
                  ⚠️ {importError}
                </div>
              )}

              <div className="scm-import-zone">
                <span className="scm-import-icon" aria-hidden="true">
                  🎼
                </span>
                <div className="scm-import-copy">
                  <strong>Or Import a MIDI / Song File</strong>
                  <p>
                    Choose any Standard MIDI file (<code>.mid</code> /{' '}
                    <code>.midi</code>) or an exported Little Jam Studio song (
                    <code>.json</code>). Melodies are automatically fitted onto
                    the rainbow C4 to C5 keys!
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mid,.midi,.json,audio/midi,application/json"
                  className="scm-file-input"
                  aria-label="Choose MIDI or JSON song file"
                  onChange={(e) => void handleFileChange(e)}
                />
                <button
                  type="button"
                  className="chunky-btn"
                  style={{
                    ['--btn-fill' as string]: '#7DD3FC',
                    ['--btn-fg' as string]: '#1E2338',
                  }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  📂 Choose .mid or .json File
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Always-Visible Modal Footer: Count, Hear Tune Preview & Save */}
        <div className="scm-footer">
          <div className="scm-footer-left">
            <span className="scm-count-badge">
              🎵 {notes.length} {notes.length === 1 ? 'note' : 'notes'} ·{' '}
              {totalBeatsDisplay} beats
            </span>
            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: isPreviewing ? '#FCA5A5' : '#FEF08A',
                ['--btn-fg' as string]: '#1E2338',
              }}
              disabled={notes.length === 0}
              onClick={handleTogglePreview}
            >
              {isPreviewing ? '⏹ Stop Preview' : '▶ Hear Tune'}
            </button>
          </div>

          <div className="scm-footer-right">
            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              onClick={() => {
                stopPreview();
                onClose();
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="chunky-btn"
              style={{
                ['--btn-fill' as string]: '#4ADE80',
                ['--btn-fg' as string]: '#1E2338',
              }}
              disabled={notes.length === 0 || isSaving}
              onClick={() => void handleSaveSong()}
            >
              💾 {isSaving ? 'Saving...' : 'Save & Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
