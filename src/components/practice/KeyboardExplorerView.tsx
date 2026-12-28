import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IStudioAudioEngine } from '../../core/audioContract';
import { ALL_BAND_MEMBERS, BandMemberMeta } from '../../core/models';
import { PRACTICE_LESSONS } from '../../core/practiceSongs';
import { MusicalPalette } from '../../core/theme';
import type { BandMember, BandVibe, PracticeLesson, PracticeLessonId } from '../../core/types';
import { PracticeKeyboard } from './PracticeKeyboard';
import type { PracticeMicSignal } from './SongCoachView';

export interface KeyboardExplorerViewProps {
  vibe: BandVibe;
  audioEngine: IStudioAudioEngine;
  showFingerNumbers: boolean;
  octaveForgiving: boolean;
  micSignal: PracticeMicSignal | null;
  onUserKeyTap?: () => void;
  onCelebrate?: () => void;
}

const LESSON_COACH_MEMBER: Record<PracticeLessonId, BandMember> = {
  rainbowNotes: 'synthUnicorn',
  highAndLow: 'bassBear',
  bouncyRhythm: 'dinoDrummer',
  magicChords: 'synthUnicorn',
};

const CHORD_WINDOW_MS = 700;

export function KeyboardExplorerView({
  vibe,
  audioEngine,
  showFingerNumbers,
  octaveForgiving,
  micSignal,
  onUserKeyTap,
  onCelebrate,
}: KeyboardExplorerViewProps) {
  const [activeLessonId, setActiveLessonId] =
    useState<PracticeLessonId>('rainbowNotes');
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [chordIndex, setChordIndex] = useState<number>(0);
  const [completedChordIds, setCompletedChordIds] = useState<Set<string>>(
    () => new Set()
  );
  const [litChordPitchClasses, setLitChordPitchClasses] = useState<Set<number>>(
    () => new Set()
  );
  const [isLessonComplete, setIsLessonComplete] = useState<boolean>(false);
  const [completedLessonIds, setCompletedLessonIds] = useState<
    Set<PracticeLessonId>
  >(() => new Set());
  const [coachMessage, setCoachMessage] = useState<string>(
    PRACTICE_LESSONS[0].initialCoachMessage
  );
  const [pressedNotes, setPressedNotes] = useState<Set<number>>(
    () => new Set()
  );
  const [coachBounce, setCoachBounce] = useState<boolean>(false);

  const activeLesson: PracticeLesson = useMemo(
    () =>
      PRACTICE_LESSONS.find((l) => l.id === activeLessonId) ??
      PRACTICE_LESSONS[0],
    [activeLessonId]
  );

  // Refs for fresh callback evaluation
  const lessonRef = useRef(activeLesson);
  lessonRef.current = activeLesson;
  const stepIndexRef = useRef(stepIndex);
  stepIndexRef.current = stepIndex;
  const chordIndexRef = useRef(chordIndex);
  chordIndexRef.current = chordIndex;
  const isCompleteRef = useRef(isLessonComplete);
  isCompleteRef.current = isLessonComplete;
  const octaveForgivingRef = useRef(octaveForgiving);
  octaveForgivingRef.current = octaveForgiving;

  const heldNotesRef = useRef<Set<number>>(new Set());
  const recentChordHitsRef = useRef<Map<number, number>>(new Map());
  const bounceTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const lastMicSeqRef = useRef<number>(0);

  const pulseCoach = useCallback(() => {
    setCoachBounce(true);
    if (bounceTimerRef.current !== null) {
      window.clearTimeout(bounceTimerRef.current);
    }
    bounceTimerRef.current = window.setTimeout(() => {
      setCoachBounce(false);
      bounceTimerRef.current = null;
    }, 260);
  }, []);

  const resetLesson = useCallback((lesson: PracticeLesson) => {
    stepIndexRef.current = 0;
    chordIndexRef.current = 0;
    isCompleteRef.current = false;
    recentChordHitsRef.current.clear();

    setStepIndex(0);
    setChordIndex(0);
    setCompletedChordIds(new Set());
    setLitChordPitchClasses(new Set());
    setIsLessonComplete(false);
    setCoachMessage(lesson.initialCoachMessage);
  }, []);

  const handleSelectLesson = useCallback(
    (lesson: PracticeLesson) => {
      setActiveLessonId(lesson.id);
      lessonRef.current = lesson;
      resetLesson(lesson);
    },
    [resetLesson]
  );

  const completeLesson = useCallback(
    (lesson: PracticeLesson) => {
      isCompleteRef.current = true;
      setIsLessonComplete(true);
      setCoachMessage(lesson.completionMessage);
      setCompletedLessonIds((prev) => new Set(prev).add(lesson.id));
      audioEngine.triggerCallout(lesson.completionCallout);
      audioEngine.triggerSfx('crowdCheer');
      onCelebrate?.();
    },
    [audioEngine, onCelebrate]
  );

  const evaluatePlayedNote = useCallback(
    (midiNote: number, fromMic = false) => {
      if (isCompleteRef.current) return;
      const lesson = lessonRef.current;

      if (lesson.kind === 'sequence' && lesson.sequence) {
        const currentStep = lesson.sequence[stepIndexRef.current];
        if (!currentStep) return;

        // High & Low teaches low C4 vs high C5, so check exact octave for touch/keys
        const forgiving =
          fromMic ||
          (lesson.id === 'highAndLow' ? false : octaveForgivingRef.current);

        if (MusicalPalette.matches(midiNote, currentStep.midiNote, forgiving)) {
          pulseCoach();
          const nextIdx = stepIndexRef.current + 1;
          stepIndexRef.current = nextIdx;
          setStepIndex(nextIdx);

          if (nextIdx >= lesson.sequence.length) {
            completeLesson(lesson);
          } else {
            setCoachMessage(lesson.sequence[nextIdx].prompt);
          }
        } else {
          const targetName =
            lesson.id === 'highAndLow'
              ? MusicalPalette.noteNameWithOctave(currentStep.midiNote)
              : MusicalPalette.noteLetter(currentStep.midiNote);
          setCoachMessage(
            `Almost! Tap the glowing ${targetName} key (Finger ${currentStep.finger})!`
          );
        }
      } else if (lesson.kind === 'chords' && lesson.chords) {
        const targetChord = lesson.chords[chordIndexRef.current];
        if (!targetChord) return;

        const now = performance.now();
        recentChordHitsRef.current.set(midiNote, now);
        // Prune notes older than the forgiving chord window
        recentChordHitsRef.current.forEach((time, note) => {
          if (now - time > CHORD_WINDOW_MS) {
            recentChordHitsRef.current.delete(note);
          }
        });

        const candidateNotes = new Set<number>([
          ...recentChordHitsRef.current.keys(),
          ...heldNotesRef.current.values(),
        ]);

        const candidatePcs = new Set<number>(
          Array.from(candidateNotes, (n) => MusicalPalette.pitchClass(n))
        );
        const targetPcs = targetChord.midiNotes.map((n) =>
          MusicalPalette.pitchClass(n)
        );
        setLitChordPitchClasses(candidatePcs);

        const matchedAll = targetPcs.every((pc) => candidatePcs.has(pc));
        if (matchedAll) {
          pulseCoach();
          recentChordHitsRef.current.clear();
          audioEngine.triggerSfx('marimbaSparkle');

          setCompletedChordIds((prev) => new Set(prev).add(targetChord.id));

          const nextChordIdx = chordIndexRef.current + 1;
          chordIndexRef.current = nextChordIdx;
          setChordIndex(nextChordIdx);
          setLitChordPitchClasses(new Set());

          if (nextChordIdx >= lesson.chords.length) {
            completeLesson(lesson);
          } else {
            const nextChord = lesson.chords[nextChordIdx];
            const letters = nextChord.midiNotes
              .map((n) => MusicalPalette.noteLetter(n))
              .join(' + ');
            setCoachMessage(
              `Awesome ${targetChord.name}! Now press ${letters} for the ${nextChord.name}!`
            );
          }
        }
      }
    },
    [audioEngine, completeLesson, pulseCoach]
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
      const voice =
        lessonRef.current.id === 'highAndLow' && midiNote < 64
          ? 'funkyPiano'
          : 'sparkleKeytar';
      const member: BandMember =
        lessonRef.current.id === 'highAndLow' && midiNote < 64
          ? 'bassBear'
          : 'synthUnicorn';
      const playMidi =
        member === 'bassBear' ? Math.max(36, midiNote - 12) : midiNote;

      audioEngine.noteOn(member, playMidi, velocity, voice, {
        bypassMixer: true,
      });
      heldNotesRef.current.add(midiNote);
      setPressedNotes((prev) => new Set(prev).add(midiNote));
      evaluatePlayedNote(midiNote, false);
    },
    [audioEngine, evaluatePlayedNote, onUserKeyTap]
  );

  const handleKeyboardNoteOff = useCallback(
    (midiNote: number) => {
      const member: BandMember =
        lessonRef.current.id === 'highAndLow' && midiNote < 64
          ? 'bassBear'
          : 'synthUnicorn';
      const playMidi =
        member === 'bassBear' ? Math.max(36, midiNote - 12) : midiNote;
      audioEngine.noteOff(member, playMidi);
      heldNotesRef.current.delete(midiNote);
      setPressedNotes((prev) => {
        if (!prev.has(midiNote)) return prev;
        const next = new Set(prev);
        next.delete(midiNote);
        return next;
      });
    },
    [audioEngine]
  );

  const handleHearTarget = useCallback(() => {
    void audioEngine.unlock();
    const lesson = lessonRef.current;
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
    }

    if (lesson.kind === 'sequence' && lesson.sequence) {
      const step = lesson.sequence[stepIndexRef.current];
      if (!step) return;
      audioEngine.noteOn('synthUnicorn', step.midiNote, 98, 'funkyPiano', {
        bypassMixer: true,
      });
      previewTimerRef.current = window.setTimeout(() => {
        audioEngine.noteOff('synthUnicorn', step.midiNote);
      }, 450);
    } else if (lesson.kind === 'chords' && lesson.chords) {
      const chord = lesson.chords[chordIndexRef.current];
      if (!chord) return;
      chord.midiNotes.forEach((n) =>
        audioEngine.noteOn('synthUnicorn', n, 92, 'sparkleKeytar', {
          bypassMixer: true,
        })
      );
      previewTimerRef.current = window.setTimeout(() => {
        chord.midiNotes.forEach((n) => audioEngine.noteOff('synthUnicorn', n));
      }, 650);
    }
  }, [audioEngine]);

  useEffect(() => {
    return () => {
      if (bounceTimerRef.current !== null) {
        window.clearTimeout(bounceTimerRef.current);
      }
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, []);

  const targetKeys = useMemo(() => {
    if (isLessonComplete) return new Set<number>();
    if (activeLesson.kind === 'sequence' && activeLesson.sequence) {
      const step = activeLesson.sequence[stepIndex];
      return step ? new Set([step.midiNote]) : new Set<number>();
    }
    if (activeLesson.kind === 'chords' && activeLesson.chords) {
      const chord = activeLesson.chords[chordIndex];
      return chord ? new Set(chord.midiNotes) : new Set<number>();
    }
    return new Set<number>();
  }, [activeLesson, chordIndex, isLessonComplete, stepIndex]);

  const fingerMap = useMemo(() => {
    if (activeLesson.kind === 'chords' && activeLesson.chords) {
      const chord = activeLesson.chords[chordIndex];
      if (!chord) return {};
      const sorted = [...chord.midiNotes].sort((a, b) => a - b);
      const fingers = [1, 3, 5];
      const map: Record<number, number> = {};
      sorted.forEach((midi, idx) => {
        if (fingers[idx] !== undefined) map[midi] = fingers[idx];
      });
      return map;
    }
    return activeLesson.fingerBadges;
  }, [activeLesson, chordIndex]);

  const coachMember = BandMemberMeta[LESSON_COACH_MEMBER[activeLesson.id]];
  const totalSteps =
    activeLesson.kind === 'sequence'
      ? (activeLesson.sequence?.length ?? 0)
      : (activeLesson.chords?.length ?? 0);
  const currentProgressIndex =
    activeLesson.kind === 'sequence' ? stepIndex : chordIndex;

  const handleNextLesson = useCallback(() => {
    const idx = PRACTICE_LESSONS.findIndex((l) => l.id === activeLesson.id);
    const next = PRACTICE_LESSONS[(idx + 1) % PRACTICE_LESSONS.length];
    handleSelectLesson(next);
  }, [activeLesson.id, handleSelectLesson]);

  return (
    <div className="ke-wrap">
      {/* 4-Lesson Launcher Strip */}
      <div className="ke-lesson-grid" role="tablist" aria-label="Keyboard Explorer Lessons">
        {PRACTICE_LESSONS.map((lesson) => {
          const isSelected = lesson.id === activeLesson.id;
          const isDone = completedLessonIds.has(lesson.id);
          return (
            <button
              key={lesson.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`ke-lesson-pill${isSelected ? ' is-selected' : ''}`}
              onClick={() => handleSelectLesson(lesson)}
            >
              <span className="ke-lesson-emoji">{lesson.emoji}</span>
              <div className="ke-lesson-text">
                <span className="ke-lesson-name">
                  {lesson.shortTitle} {isDone ? '⭐' : ''}
                </span>
                <span className="ke-lesson-sub">{lesson.subtitle}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Lesson Stage */}
      <div className="pr-panel ke-stage">
        <div className="ke-coach-row">
          <img
            src={coachMember.spriteUrl}
            alt={coachMember.displayName}
            className={`ke-coach-sprite${coachBounce || isLessonComplete ? ' is-bounce' : ''}`}
          />
          <div className="cp-speech" aria-live="polite">
            <span className="cp-phase-tag is-turn">
              Lesson {activeLesson.number} · {activeLesson.title}
            </span>
            <p className="cp-speech-text">{coachMessage}</p>
          </div>
          {!isLessonComplete && (
            <button
              type="button"
              className="pr-btn pr-btn-sm pr-btn-glow"
              onClick={handleHearTarget}
            >
              🔊 Hear It
            </button>
          )}
        </div>

        {/* Step Progress Dots */}
        {activeLesson.kind === 'sequence' && activeLesson.sequence && (
          <div className="ke-dots-row" aria-label="Lesson step progress">
            {activeLesson.sequence.map((step, idx) => {
              const isDone = idx < currentProgressIndex || isLessonComplete;
              const isCurrent = !isLessonComplete && idx === currentProgressIndex;
              return (
                <span
                  key={`${step.midiNote}-${idx}`}
                  className={`ke-step-dot${isDone ? ' is-done' : ''}${
                    isCurrent ? ' is-current' : ''
                  }`}
                >
                  {isDone ? '✓' : MusicalPalette.noteLetter(step.midiNote)}
                </span>
              );
            })}
          </div>
        )}

        {/* Magic Chords Cards + 4 Bandmates Lighting Up */}
        {activeLesson.kind === 'chords' && activeLesson.chords && (
          <>
            <div className="ke-chords-row">
              {activeLesson.chords.map((chord, idx) => {
                const isDone = completedChordIds.has(chord.id);
                const isCurrent = !isLessonComplete && idx === chordIndex;
                return (
                  <div
                    key={chord.id}
                    className={`ke-chord-card${isDone ? ' is-done' : ''}${
                      isCurrent ? ' is-current' : ''
                    }`}
                  >
                    <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.92rem' }}>
                      {isDone ? '⭐ ' : ''}
                      {chord.name}
                    </strong>
                    <div className="ke-chord-notes">
                      {chord.midiNotes.map((midi) => {
                        const pc = MusicalPalette.pitchClass(midi);
                        const lit = isDone || (isCurrent && litChordPitchClasses.has(pc));
                        return (
                          <span
                            key={midi}
                            className="ke-chord-chip"
                            style={{
                              background: MusicalPalette.color(midi),
                              opacity: lit || isCurrent ? 1 : 0.6,
                              transform: lit ? 'scale(1.1)' : undefined,
                            }}
                          >
                            {MusicalPalette.noteLetter(midi)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="ke-band-row" aria-label="Bandmates cheering">
              {ALL_BAND_MEMBERS.map((memberId, idx) => {
                const meta = BandMemberMeta[memberId];
                const isLit =
                  isLessonComplete || completedChordIds.size > idx;
                return (
                  <img
                    key={memberId}
                    src={meta.spriteUrl}
                    alt={meta.displayName}
                    className={`ke-band-member${isLit ? ' is-lit' : ''}`}
                  />
                );
              })}
            </div>
          </>
        )}

        <div style={{ fontSize: '0.8rem', fontWeight: 800, opacity: 0.8 }}>
          Progress: {Math.min(currentProgressIndex, totalSteps)} / {totalSteps}{' '}
          {activeLesson.kind === 'chords' ? 'Magic Chords' : 'steps'}
        </div>

        {/* Celebratory Lesson Finish Overlay */}
        {isLessonComplete && (
          <div className="pr-finish-overlay" role="dialog" aria-label="Lesson complete">
            <img
              src={coachMember.spriteUrl}
              alt={coachMember.displayName}
              className="pr-finish-sprite"
            />
            <h3 className="pr-finish-title">
              🎉 {activeLesson.emoji} {activeLesson.title} Complete!
            </h3>
            <p className="pr-finish-sub">{activeLesson.completionMessage}</p>
            <div className="pr-finish-actions">
              <button
                type="button"
                className="pr-btn pr-btn-glow"
                onClick={() => resetLesson(activeLesson)}
              >
                🔁 Play Again
              </button>
              <button
                type="button"
                className="pr-btn pr-btn-positive"
                onClick={handleNextLesson}
              >
                ⏭ Next Lesson
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Connected Practice Keyboard */}
      <PracticeKeyboard
        vibe={vibe}
        activeNotes={pressedNotes}
        targetNotes={targetKeys}
        fingerMap={fingerMap}
        showFingerNumbers={showFingerNumbers}
        showTwoBlackKeysLandmark={activeLesson.showTwoBlackKeysLandmark}
        onNoteOn={handleKeyboardNoteOn}
        onNoteOff={handleKeyboardNoteOff}
      />
    </div>
  );
}
