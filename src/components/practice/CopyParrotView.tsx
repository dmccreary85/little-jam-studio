import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IStudioAudioEngine } from '../../core/audioContract';
import { BandMemberMeta } from '../../core/models';
import { MusicalPalette } from '../../core/theme';
import type { BandVibe } from '../../core/types';
import { PracticeKeyboard } from './PracticeKeyboard';
import type { PracticeMicSignal } from './SongCoachView';

export type ParrotDifficultyId = 'starter' | 'groovy' | 'superstar';

interface ParrotDifficultyConfig {
  id: ParrotDifficultyId;
  label: string;
  stars: string;
  summary: string;
  allowedNotes: readonly number[];
  minLength: number;
  maxLength: number;
}

const PARROT_DIFFICULTIES: readonly ParrotDifficultyConfig[] = [
  {
    id: 'starter',
    label: 'Starter',
    stars: '★',
    summary: '3 notes',
    allowedNotes: [60, 62, 64, 65, 67],
    minLength: 3,
    maxLength: 3,
  },
  {
    id: 'groovy',
    label: 'Groovy',
    stars: '★★',
    summary: '4 notes',
    allowedNotes: [60, 62, 64, 65, 67, 69],
    minLength: 4,
    maxLength: 4,
  },
  {
    id: 'superstar',
    label: 'Superstar',
    stars: '★★★',
    summary: '5–6 notes',
    allowedNotes: [60, 62, 64, 65, 67, 69, 71, 72],
    minLength: 5,
    maxLength: 6,
  },
];

type ParrotPhase = 'ready' | 'listening' | 'kidTurn' | 'gentleRetry' | 'celebrating';

const CELEBRATION_CHEERS = [
  'Squawk-tastic! You nailed every note!',
  'Polly wants an encore! Awesome ears!',
  'Spot on! You have superstar parrot ears!',
  'Woohoo! That melody sounded mega!',
] as const;

function generateCatchyMelody(config: ParrotDifficultyConfig): number[] {
  const pool = config.allowedNotes;
  const length =
    config.minLength === config.maxLength
      ? config.minLength
      : config.minLength +
        Math.floor(Math.random() * (config.maxLength - config.minLength + 1));

  // Start on a friendly musical anchor (C, E, or G)
  const anchors = pool.filter((n) => n === 60 || n === 64 || n === 67);
  const startNote =
    anchors[Math.floor(Math.random() * anchors.length)] ?? pool[0];
  let idx = Math.max(0, pool.indexOf(startNote));
  const phrase: number[] = [pool[idx]];

  for (let step = 1; step < length; step++) {
    const offsets = [-2, -1, 0, 1, 2].filter((off) => {
      const nextIdx = idx + off;
      if (nextIdx < 0 || nextIdx >= pool.length) return false;
      // Avoid 3 identical notes in a row
      if (off === 0 && step >= 2 && phrase[step - 1] === phrase[step - 2]) {
        return false;
      }
      return true;
    });
    const chosen = offsets[Math.floor(Math.random() * offsets.length)] ?? 0;
    idx = Math.min(pool.length - 1, Math.max(0, idx + chosen));
    phrase.push(pool[idx]);
  }

  // Guarantee at least 2 distinct pitches
  if (new Set(phrase).size === 1 && pool.length > 1) {
    phrase[phrase.length - 1] = pool[idx === 0 ? 1 : idx - 1];
  }

  return phrase;
}

export interface CopyParrotViewProps {
  vibe: BandVibe;
  audioEngine: IStudioAudioEngine;
  octaveForgiving: boolean;
  micSignal: PracticeMicSignal | null;
  onUserKeyTap?: () => void;
  onCelebrate?: () => void;
}

export function CopyParrotView({
  vibe,
  audioEngine,
  octaveForgiving,
  micSignal,
  onUserKeyTap,
  onCelebrate,
}: CopyParrotViewProps) {
  const [difficultyId, setDifficultyId] =
    useState<ParrotDifficultyId>('starter');
  const [phase, setPhase] = useState<ParrotPhase>('ready');
  const [phrase, setPhrase] = useState<number[]>([]);
  const [singingSlotIndex, setSingingSlotIndex] = useState<number | null>(null);
  const [expectedIndex, setExpectedIndex] = useState<number>(0);
  const [matchedIndices, setMatchedIndices] = useState<Set<number>>(
    () => new Set()
  );
  const [activeParrotNote, setActiveParrotNote] = useState<number | null>(null);
  const [pressedNotes, setPressedNotes] = useState<Set<number>>(
    () => new Set()
  );
  const [wobbleNote, setWobbleNote] = useState<number | null>(null);
  const [parrotWiggle, setParrotWiggle] = useState<boolean>(false);
  const [showHints, setShowHints] = useState<boolean>(false);
  const [roundsWon, setRoundsWon] = useState<number>(0);
  const [speech, setSpeech] = useState<string>(
    'Squawk! Tap Play Melody and copy my tune!'
  );

  const playRunIdRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);
  const soundingParrotNoteRef = useRef<number | null>(null);
  const wobbleTimerRef = useRef<number | null>(null);
  const lastMicSeqRef = useRef<number>(0);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const phraseRef = useRef(phrase);
  phraseRef.current = phrase;
  const expectedIndexRef = useRef(expectedIndex);
  expectedIndexRef.current = expectedIndex;
  const octaveForgivingRef = useRef(octaveForgiving);
  octaveForgivingRef.current = octaveForgiving;
  const roundsWonRef = useRef(roundsWon);
  roundsWonRef.current = roundsWon;

  const difficultyConfig = useMemo(
    () =>
      PARROT_DIFFICULTIES.find((d) => d.id === difficultyId) ??
      PARROT_DIFFICULTIES[0],
    [difficultyId]
  );

  const stopParrotPlayback = useCallback(() => {
    playRunIdRef.current += 1;
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (soundingParrotNoteRef.current !== null) {
      audioEngine.noteOff('synthUnicorn', soundingParrotNoteRef.current);
      soundingParrotNoteRef.current = null;
    }
    setActiveParrotNote(null);
    setSingingSlotIndex(null);
  }, [audioEngine]);

  const playMelodySequence = useCallback(
    (melody: number[]) => {
      void audioEngine.unlock();
      stopParrotPlayback();

      const runId = ++playRunIdRef.current;
      setPhase('listening');
      phaseRef.current = 'listening';
      setSpeech('Listen closely... 🎵');

      const noteDurationMs = 430;
      const gapMs = 150;

      melody.forEach((midi, idx) => {
        const startAt = idx * (noteDurationMs + gapMs);
        const tOn = window.setTimeout(() => {
          if (playRunIdRef.current !== runId) return;
          soundingParrotNoteRef.current = midi;
          setActiveParrotNote(midi);
          setSingingSlotIndex(idx);
          audioEngine.noteOn('synthUnicorn', midi, 102, 'kalimbaBell', {
            bypassMixer: true,
          });
        }, startAt);

        const tOff = window.setTimeout(() => {
          if (playRunIdRef.current !== runId) return;
          audioEngine.noteOff('synthUnicorn', midi);
          if (soundingParrotNoteRef.current === midi) {
            soundingParrotNoteRef.current = null;
          }
          setActiveParrotNote(null);
        }, startAt + noteDurationMs);

        timersRef.current.push(tOn, tOff);
      });

      const doneAt = melody.length * (noteDurationMs + gapMs) + 60;
      const tDone = window.setTimeout(() => {
        if (playRunIdRef.current !== runId) return;
        setSingingSlotIndex(null);
        setPhase('kidTurn');
        phaseRef.current = 'kidTurn';
        setSpeech('Your turn! Play it back! 🎹');
      }, doneAt);
      timersRef.current.push(tDone);
    },
    [audioEngine, stopParrotPlayback]
  );

  const startNewRound = useCallback(
    (config: ParrotDifficultyConfig = difficultyConfig) => {
      const nextPhrase = generateCatchyMelody(config);
      phraseRef.current = nextPhrase;
      expectedIndexRef.current = 0;
      setPhrase(nextPhrase);
      setExpectedIndex(0);
      setMatchedIndices(new Set());
      playMelodySequence(nextPhrase);
    },
    [difficultyConfig, playMelodySequence]
  );

  const handleReplay = useCallback(() => {
    if (phraseRef.current.length === 0) {
      startNewRound();
      return;
    }
    playMelodySequence(phraseRef.current);
  }, [playMelodySequence, startNewRound]);

  const handleSelectDifficulty = useCallback(
    (nextId: ParrotDifficultyId) => {
      stopParrotPlayback();
      setDifficultyId(nextId);
      const nextCfg =
        PARROT_DIFFICULTIES.find((d) => d.id === nextId) ??
        PARROT_DIFFICULTIES[0];
      phraseRef.current = [];
      expectedIndexRef.current = 0;
      setPhrase([]);
      setExpectedIndex(0);
      setMatchedIndices(new Set());
      setPhase('ready');
      phaseRef.current = 'ready';
      setSpeech(
        `Ready for ${nextCfg.label} (${nextCfg.summary})! Tap Play Melody!`
      );
    },
    [stopParrotPlayback]
  );

  const evaluateNote = useCallback(
    (midiNote: number, fromMic = false) => {
      if (phaseRef.current !== 'kidTurn' && phaseRef.current !== 'gentleRetry') {
        return;
      }
      const idx = expectedIndexRef.current;
      const expected = phraseRef.current[idx];
      if (expected === undefined) return;

      const forgiving = fromMic ? true : octaveForgivingRef.current;
      if (MusicalPalette.matches(midiNote, expected, forgiving)) {
        setMatchedIndices((prev) => new Set(prev).add(idx));
        const nextIdx = idx + 1;
        expectedIndexRef.current = nextIdx;
        setExpectedIndex(nextIdx);

        if (nextIdx >= phraseRef.current.length) {
          const nextWins = roundsWonRef.current + 1;
          roundsWonRef.current = nextWins;
          setRoundsWon(nextWins);
          setPhase('celebrating');
          phaseRef.current = 'celebrating';
          setSpeech(CELEBRATION_CHEERS[nextWins % CELEBRATION_CHEERS.length]);

          audioEngine.triggerCallout(
            nextWins % 3 === 0 ? 'mega-groove' : 'awesome-riff'
          );
          audioEngine.triggerSfx('marimbaSparkle');
          onCelebrate?.();
        } else {
          setPhase('kidTurn');
          phaseRef.current = 'kidTurn';
          const remaining = phraseRef.current.length - nextIdx;
          setSpeech(
            `Nice! ${remaining} more ${remaining === 1 ? 'note' : 'notes'} to go!`
          );
        }
      } else {
        // Forgiving gentle wobble — never a harsh buzzer!
        setPhase('gentleRetry');
        phaseRef.current = 'gentleRetry';
        setSpeech('Close! Try another key — or tap Hear Again!');
        setWobbleNote(midiNote);
        setParrotWiggle(true);
        if (wobbleTimerRef.current !== null) {
          window.clearTimeout(wobbleTimerRef.current);
        }
        wobbleTimerRef.current = window.setTimeout(() => {
          setWobbleNote(null);
          setParrotWiggle(false);
          wobbleTimerRef.current = null;
        }, 420);
      }
    },
    [audioEngine, onCelebrate]
  );

  // Incoming acoustic mic signal
  useEffect(() => {
    if (!micSignal || micSignal.seq === lastMicSeqRef.current) return;
    lastMicSeqRef.current = micSignal.seq;
    evaluateNote(micSignal.midiNote, true);
  }, [evaluateNote, micSignal]);

  const handleKeyboardNoteOn = useCallback(
    (midiNote: number, velocity: number) => {
      void audioEngine.unlock();
      onUserKeyTap?.();
      audioEngine.noteOn('synthUnicorn', midiNote, velocity, 'kalimbaBell', {
        bypassMixer: true,
      });
      setPressedNotes((prev) => new Set(prev).add(midiNote));
      evaluateNote(midiNote, false);
    },
    [audioEngine, evaluateNote, onUserKeyTap]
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

  useEffect(() => {
    return () => {
      stopParrotPlayback();
      if (wobbleTimerRef.current !== null) {
        window.clearTimeout(wobbleTimerRef.current);
      }
    };
  }, [stopParrotPlayback]);

  const targetKeys = useMemo(() => {
    const set = new Set<number>();
    if (activeParrotNote !== null) {
      set.add(activeParrotNote);
    } else if (
      showHints &&
      (phase === 'kidTurn' || phase === 'gentleRetry') &&
      phrase[expectedIndex] !== undefined
    ) {
      set.add(phrase[expectedIndex]);
    }
    return set;
  }, [activeParrotNote, expectedIndex, phase, phrase, showHints]);

  const activeKeys = useMemo(() => {
    const set = new Set<number>(pressedNotes);
    if (activeParrotNote !== null) {
      set.add(activeParrotNote);
    }
    return set;
  }, [activeParrotNote, pressedNotes]);

  const parrotSpriteUrl = BandMemberMeta.sillyParrot.spriteUrl;

  return (
    <div className="cp-wrap">
      {/* Difficulty Selector & Streak */}
      <div className="cp-top-controls">
        <div className="sc-seg-pill" role="radiogroup" aria-label="Parrot difficulty">
          {PARROT_DIFFICULTIES.map((cfg) => {
            const active = cfg.id === difficultyId;
            return (
              <button
                key={cfg.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`sc-seg-btn${active ? ' is-active' : ''}`}
                onClick={() => handleSelectDifficulty(cfg.id)}
              >
                {cfg.stars} {cfg.label} · {cfg.summary}
              </button>
            );
          })}
        </div>

        <div className="sc-controls-group">
          <button
            type="button"
            className={`pr-btn pr-btn-sm${showHints ? ' pr-btn-glow is-active' : ''}`}
            onClick={() => setShowHints((prev) => !prev)}
          >
            💡 {showHints ? 'Key Hints ON' : 'Key Hints'}
          </button>

          <span className="pl-progress-pill" style={{ padding: '5px 12px', fontSize: '0.84rem' }}>
            ⭐ {roundsWon} {roundsWon === 1 ? 'Melody' : 'Melodies'}
          </span>
        </div>
      </div>

      {/* Animated Parrot Stage */}
      <div className="pr-panel cp-stage">
        <div className="cp-parrot-row">
          <img
            src={parrotSpriteUrl}
            alt="Silly Parrot"
            className={`cp-parrot-sprite${
              phase === 'listening'
                ? ' is-singing'
                : phase === 'celebrating'
                  ? ' is-celebrating'
                  : parrotWiggle
                    ? ' is-wiggle'
                    : ''
            }`}
          />

          <div className="cp-speech" aria-live="polite">
            <span
              className={`cp-phase-tag ${
                phase === 'listening'
                  ? 'is-listen'
                  : phase === 'celebrating'
                    ? 'is-win'
                    : 'is-turn'
              }`}
            >
              {phase === 'listening'
                ? '👂 Listen...'
                : phase === 'celebrating'
                  ? '🎉 Woohoo!'
                  : phase === 'ready'
                    ? '🦜 Ear Game'
                    : '🎹 Your turn!'}
            </span>
            <p className="cp-speech-text">{speech}</p>
          </div>
        </div>

        {/* Melody Note Slots */}
        {phrase.length > 0 && (
          <div className="cp-slots" aria-label="Parrot melody slots">
            {phrase.map((midi, idx) => {
              const isMatched = matchedIndices.has(idx);
              const isSinging = singingSlotIndex === idx;
              const isNext =
                (phase === 'kidTurn' || phase === 'gentleRetry') &&
                expectedIndex === idx;
              const color = MusicalPalette.color(midi);
              const revealed = isMatched || isSinging || showHints || phase === 'celebrating';

              return (
                <div
                  key={`${idx}-${midi}`}
                  className={`cp-slot${isSinging ? ' is-singing-now' : ''}${
                    isNext ? ' is-current-expected' : ''
                  }${isMatched ? ' is-matched' : ''}`}
                  style={
                    isMatched || isSinging || phase === 'celebrating'
                      ? { background: color }
                      : showHints && isNext
                        ? { background: color, opacity: 0.72 }
                        : undefined
                  }
                >
                  {revealed ? MusicalPalette.noteLetter(midi) : '?'}
                </div>
              );
            })}
          </div>
        )}

        {/* Action Buttons */}
        <div className="cp-action-row">
          {phase === 'ready' ? (
            <button
              type="button"
              className="pr-btn pr-btn-accent"
              onClick={() => startNewRound()}
            >
              🦜 Play Melody!
            </button>
          ) : phase === 'celebrating' ? (
            <>
              <button
                type="button"
                className="pr-btn pr-btn-positive"
                onClick={() => startNewRound()}
              >
                🦜 Next Melody!
              </button>
              <button
                type="button"
                className="pr-btn pr-btn-sm"
                onClick={handleReplay}
              >
                🔊 Hear It Again
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="pr-btn pr-btn-glow"
                disabled={phase === 'listening'}
                onClick={handleReplay}
              >
                🔊 Hear Again
              </button>
              <button
                type="button"
                className="pr-btn pr-btn-sm"
                onClick={() => startNewRound()}
              >
                🎲 New Melody
              </button>
            </>
          )}
        </div>
      </div>

      {/* Rainbow Keyboard */}
      <PracticeKeyboard
        vibe={vibe}
        activeNotes={activeKeys}
        targetNotes={targetKeys}
        showFingerNumbers={false}
        wobbleNote={wobbleNote}
        disabled={phase === 'listening'}
        onNoteOn={handleKeyboardNoteOn}
        onNoteOff={handleKeyboardNoteOff}
      />
    </div>
  );
}
