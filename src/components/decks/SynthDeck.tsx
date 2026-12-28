import { useCallback, useRef, useState } from 'react';
import { Circle, Square, Trash2 } from 'lucide-react';
import {
  ALL_SYNTH_VOICES,
  MagicChord,
  PRO_MAGIC_CHORDS,
  SynthVoiceMeta,
  detectedNoteLabel,
  getMasterFxSettings,
  type MagicChordPreset,
} from '../../core/models';
import { ALLOWED_SAMPLE_DURATIONS } from '../../state/sampleHelpers';
import { TrackLayerDisplay } from '../../state/displayHelpers';
import { useStudio } from '../../state/StudioContext';
import {
  DeckEditButton,
  DeckLayerStrip,
  DeckUndoButton,
} from './DeckLayerStrip';
import {
  PianoKeyboard,
  ProMasterFxStrip,
  ProSoundLabBar,
} from './PianoKeyboard';
import '../../styles/pro-decks.css';

const EMPTY_SAMPLE_HINT_TOAST =
  "🎙️ Tap 'Record My Sound' above first, then play the keys!";

export function SynthDeck() {
  const {
    studioTier,
    project,
    audioSnapshot,
    micLevel,
    activeNotes,
    triggerNoteOn,
    triggerNoteOff,
    setSynthVoice,
    setMasterFxAction,
    setRecordQuantizeAction,
    proScale,
    setProScale,
    proScaleLock,
    setProScaleLock,
    triggerFourBarRecord,
    clearMemberTrack,
    customSampleMaxSeconds,
    setCustomSampleMaxSeconds,
    toggleCustomSampleRecording,
    toggleCustomSampleLoop,
    savedSamples,
    openSampleEditor,
    openSavedSamples,
    showToast,
  } = useStudio();

  const [proOctaves, setProOctaves] = useState<1 | 2>(2);

  const [pressedChords, setPressedChords] = useState<Set<string>>(
    () => new Set()
  );
  const activeChordPointersRef = useRef<Map<number, MagicChordPreset>>(
    new Map()
  );
  const activeChordKbdRef = useRef<Map<string, MagicChordPreset>>(new Map());

  const isPro = studioTier === 'pro';
  const isRec = audioSnapshot.recordingMember === 'synthUnicorn';
  const isSamplerSelected = project.synthVoice === 'customSampler';
  const isSampling = audioSnapshot.isSamplingCustomSound;
  const isWaitingForMic =
    isSampling && audioSnapshot.isWaitingForMicPermission;
  const noteCount = project.synthNotes.length;
  const hasLayers = project.synthLayers.length > 0;
  const isEmpty = noteCount === 0 && !hasLayers;
  const sample = project.customSample;
  const isSamplerEmpty = isSamplerSelected && !sample;
  const fx = getMasterFxSettings(project);
  const recordQuantize = project.recordQuantize ?? 'off';
  const displayedChords = isPro ? PRO_MAGIC_CHORDS : MagicChord;

  const syncPressedChords = () => {
    const ids = new Set<string>();
    for (const c of activeChordPointersRef.current.values()) ids.add(c.id);
    for (const c of activeChordKbdRef.current.values()) ids.add(c.id);
    setPressedChords(ids);
  };

  const handleNoteOn = useCallback(
    (midi: number) => {
      if (isSamplerEmpty) {
        showToast(EMPTY_SAMPLE_HINT_TOAST);
        return;
      }
      triggerNoteOn('synthUnicorn', midi, 108);
    },
    [isSamplerEmpty, showToast, triggerNoteOn]
  );

  const handleNoteOff = useCallback(
    (midi: number) => {
      triggerNoteOff('synthUnicorn', midi);
    },
    [triggerNoteOff]
  );

  const handleChordDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    chord: MagicChordPreset
  ) => {
    e.preventDefault();
    if (isSamplerEmpty) {
      showToast(EMPTY_SAMPLE_HINT_TOAST);
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }
    if (activeChordPointersRef.current.has(e.pointerId)) return;
    activeChordPointersRef.current.set(e.pointerId, chord);
    for (const midi of chord.midiNotes) {
      triggerNoteOn('synthUnicorn', midi, 105);
    }
    syncPressedChords();
  };

  const handleChordUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const chord = activeChordPointersRef.current.get(e.pointerId);
    if (!chord) return;
    activeChordPointersRef.current.delete(e.pointerId);
    for (const midi of chord.midiNotes) {
      triggerNoteOff('synthUnicorn', midi);
    }
    syncPressedChords();
  };

  const handleChordKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    chord: MagicChordPreset
  ) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.repeat) return;
    if (isSamplerEmpty) {
      showToast(EMPTY_SAMPLE_HINT_TOAST);
      return;
    }
    if (activeChordKbdRef.current.has(chord.id)) return;
    activeChordKbdRef.current.set(chord.id, chord);
    for (const midi of chord.midiNotes) {
      triggerNoteOn('synthUnicorn', midi, 105);
    }
    syncPressedChords();
  };

  const handleChordKeyUp = (chord: MagicChordPreset) => {
    if (!activeChordKbdRef.current.has(chord.id)) return;
    activeChordKbdRef.current.delete(chord.id);
    for (const midi of chord.midiNotes) {
      triggerNoteOff('synthUnicorn', midi);
    }
    syncPressedChords();
  };

  const sampleElapsed = Math.min(
    customSampleMaxSeconds,
    audioSnapshot.sampleRecordingProgress * customSampleMaxSeconds
  );

  const detectedPitchLabel = sample ? detectedNoteLabel(sample) : null;

  // Avoid two competing red buttons when My Sound is selected and still empty
  const deckRecordFill = isRec
    ? '#F97316'
    : isSamplerEmpty
      ? '#6366F1'
      : '#FF5E7E';

  return (
    <section className="deck-card" aria-label="Synth Unicorn Deck">
      {/* Row 1: Header + Voice Pills + Record/Edit/Undo/Clear */}
      <div className="deck-header">
        <div className="deck-header__left">
          <div className="deck-header__title">
            <span aria-hidden="true">🦄</span>
            <span>Synth Unicorn</span>
          </div>

          {isRec && (
            <span className="deck-status-pill deck-status-pill--live">
              {audioSnapshot.countInBeat !== null
                ? `● Count ${audioSnapshot.countInBeat}...`
                : `● Bar ${audioSnapshot.currentBar + 1}/4 · ${audioSnapshot.recordingNoteCount} ${
                    audioSnapshot.recordingNoteCount === 1 ? 'note' : 'notes'
                  }`}
            </span>
          )}

          <div
            className="synth-voice-strip"
            role="radiogroup"
            aria-label="Synth voice"
          >
            {ALL_SYNTH_VOICES.map((voice) => {
              const meta = SynthVoiceMeta[voice];
              const isSelected = project.synthVoice === voice;
              const isCustom = voice === 'customSampler';
              return (
                <button
                  key={voice}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`chunky-btn chunky-btn--xs ${
                    isSelected ? 'is-pressed' : ''
                  }`}
                  style={{
                    ['--btn-fill' as string]: isSelected
                      ? isCustom
                        ? '#F43F5E'
                        : '#C084FC'
                      : 'var(--card-secondary)',
                    ['--btn-fg' as string]: isSelected
                      ? '#FFFFFF'
                      : 'var(--ink)',
                  }}
                  onClick={() => setSynthVoice(voice)}
                >
                  <span aria-hidden="true">{meta.emoji}</span>
                  <span>{TrackLayerDisplay.shortVoiceName(voice)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="deck-header__actions">
          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: deckRecordFill,
              ['--btn-fg' as string]: '#FFFFFF',
            }}
            onClick={() => triggerFourBarRecord('synthUnicorn')}
          >
            {isRec ? (
              <Square size={12} fill="currentColor" strokeWidth={2.5} />
            ) : (
              <Circle size={12} fill="currentColor" strokeWidth={2.5} />
            )}
            <span>{isRec ? 'Done' : hasLayers ? 'Add a Part' : 'Record'}</span>
          </button>

          <DeckEditButton member="synthUnicorn" label="Edit Notes" />
          <DeckUndoButton member="synthUnicorn" />

          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: '#FFE4E6',
              ['--btn-fg' as string]: '#BE123C',
            }}
            onClick={() => clearMemberTrack('synthUnicorn')}
            disabled={isEmpty}
          >
            <Trash2 size={13} strokeWidth={2.6} />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Visible Recorded Layer Pills Strip */}
      <DeckLayerStrip member="synthUnicorn" />

      {/* Pro Sound Lab + Live Master FX Strip (Pro Jam Ages 7-10 only) */}
      {isPro && (
        <>
          <ProSoundLabBar
            octaves={proOctaves}
            onChangeOctaves={setProOctaves}
            scale={proScale}
            onChangeScale={setProScale}
            scaleLock={proScaleLock}
            onToggleScaleLock={() => setProScaleLock(!proScaleLock)}
            recordQuantize={recordQuantize}
            onChangeRecordQuantize={setRecordQuantizeAction}
          />
          <ProMasterFxStrip fx={fx} onChangeFx={setMasterFxAction} />
        </>
      )}

      {/* Kid-Friendly Hero Sampler Bar with Progressive Disclosure when My Sound is active */}
      {isSamplerSelected && (
        <div
          className="sampler-hero-bar"
          role="region"
          aria-label="My Sound Sampler"
        >
          {!sample ? (
            <>
              <div className="sampler-hero-group">
                <button
                  type="button"
                  className="chunky-btn chunky-btn--sm"
                  style={{
                    ['--btn-fill' as string]: isSampling
                      ? '#EA580C'
                      : '#FF3B5C',
                    ['--btn-fg' as string]: '#FFFFFF',
                  }}
                  onClick={() => void toggleCustomSampleRecording()}
                >
                  <span aria-hidden="true">{isSampling ? '■' : '🔴'}</span>
                  <span>
                    {isWaitingForMic
                      ? 'Allow Mic...'
                      : isSampling
                        ? `Stop ${sampleElapsed.toFixed(1)}s`
                        : 'Record My Sound'}
                  </span>
                </button>

                {isSampling && !isWaitingForMic && (
                  <div
                    className="sampler-live-meter"
                    title="Microphone volume meter"
                    aria-label="Live volume meter"
                  >
                    <div
                      className="sampler-live-meter__fill"
                      style={{
                        width: `${Math.round(
                          Math.min(1, Math.max(0.08, micLevel)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                )}

                {isWaitingForMic ? (
                  <span className="sampler-badge">
                    🎤 Ask a grown-up to tap Allow!
                  </span>
                ) : audioSnapshot.customSampleIssue ? (
                  <span className="sampler-badge sampler-badge--error">
                    {audioSnapshot.customSampleIssue}
                  </span>
                ) : (
                  <span className="sampler-empty-prompt">
                    Record any funny noise and play it on the rainbow keys!
                  </span>
                )}
              </div>

              {savedSamples.length > 0 && (
                <div className="sampler-hero-group">
                  <button
                    type="button"
                    className="chunky-btn chunky-btn--xs"
                    style={{ ['--btn-fill' as string]: '#E9D5FF' }}
                    onClick={openSavedSamples}
                  >
                    <span aria-hidden="true">📂</span>
                    <span>My Sounds ({savedSamples.length})</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="sampler-hero-group">
                <button
                  type="button"
                  className="chunky-btn chunky-btn--sm"
                  style={{
                    ['--btn-fill' as string]: isSampling
                      ? '#EA580C'
                      : '#FF3B5C',
                    ['--btn-fg' as string]: '#FFFFFF',
                  }}
                  onClick={() => void toggleCustomSampleRecording()}
                >
                  <span aria-hidden="true">{isSampling ? '■' : '🔴'}</span>
                  <span>
                    {isWaitingForMic
                      ? 'Allow Mic...'
                      : isSampling
                        ? `Stop ${sampleElapsed.toFixed(1)}s`
                        : 'Record'}
                  </span>
                </button>

                <div
                  className="sampler-dur-pills"
                  role="group"
                  aria-label="Max recording seconds"
                >
                  {ALLOWED_SAMPLE_DURATIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      disabled={isSampling}
                      className={`sampler-dur-btn ${
                        customSampleMaxSeconds === sec ? 'is-active' : ''
                      }`}
                      onClick={() => setCustomSampleMaxSeconds(sec)}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                <div
                  className="sampler-live-meter"
                  title="Microphone volume meter"
                  aria-label="Live volume meter"
                >
                  <div
                    className="sampler-live-meter__fill"
                    style={{
                      width: `${Math.round(
                        Math.min(1, isSampling ? Math.max(0.08, micLevel) : 0) *
                          100
                      )}%`,
                    }}
                  />
                </div>

                {isWaitingForMic ? (
                  <span className="sampler-badge">
                    🎤 Ask a grown-up to tap Allow!
                  </span>
                ) : audioSnapshot.customSampleIssue ? (
                  <span className="sampler-badge sampler-badge--error">
                    {audioSnapshot.customSampleIssue}
                  </span>
                ) : (
                  <span className="sampler-badge">
                    <span>{sample.emoji}</span>
                    <span>
                      {detectedPitchLabel
                        ? `Tuned to ${detectedPitchLabel}`
                        : sample.name || 'Musical'}{' '}
                      · {sample.durationSec.toFixed(1)}s
                    </span>
                  </span>
                )}
              </div>

              <div className="sampler-hero-group">
                <button
                  type="button"
                  className={`chunky-btn chunky-btn--xs ${
                    sample.loopEnabled ? 'is-pressed' : ''
                  }`}
                  style={{
                    ['--btn-fill' as string]: sample.loopEnabled
                      ? '#2DD4BF'
                      : '#FFFFFF',
                  }}
                  onClick={toggleCustomSampleLoop}
                >
                  <span aria-hidden="true">🔁</span>
                  <span>Loop</span>
                </button>

                <button
                  type="button"
                  className="chunky-btn chunky-btn--xs"
                  style={{ ['--btn-fill' as string]: '#FEF08A' }}
                  onClick={() => openSampleEditor(sample)}
                >
                  <span aria-hidden="true">✂️</span>
                  <span>Trim Sound</span>
                </button>

                <button
                  type="button"
                  className="chunky-btn chunky-btn--xs"
                  style={{ ['--btn-fill' as string]: '#E9D5FF' }}
                  onClick={openSavedSamples}
                >
                  <span aria-hidden="true">📂</span>
                  <span>My Sounds ({savedSamples.length})</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* 1-Tap Magic Chords Row (4 chords in Little Jam, 6 diatonic chords in Pro Jam) */}
      <div className="magic-chords-row">
        <span className="magic-chords-label">
          {isPro ? '✨ Diatonic Chords' : '✨ Magic Chords'}
        </span>
        <div
          className={`magic-chords-grid ${
            isPro ? 'magic-chords-grid--pro' : ''
          }`}
        >
          {displayedChords.map((chord) => {
            const pressed = pressedChords.has(chord.id);
            return (
              <button
                key={chord.id}
                type="button"
                className={`magic-chord-pad ${pressed ? 'is-pressed' : ''}`}
                style={{ ['--chord-color' as string]: chord.colorHex }}
                onPointerDown={(e) => handleChordDown(e, chord)}
                onPointerUp={handleChordUp}
                onPointerCancel={handleChordUp}
                onLostPointerCapture={handleChordUp}
                onKeyDown={(e) => handleChordKeyDown(e, chord)}
                onKeyUp={() => handleChordKeyUp(chord)}
                onBlur={() => handleChordKeyUp(chord)}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={`Play ${chord.title} chord`}
              >
                <span aria-hidden="true">{chord.emoji}</span>
                <span>{chord.shortSymbol}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Touch Rainbow Piano Keyboard (1-Octave in Little Jam, 1/2-Octave + Scale Guide in Pro Jam) */}
      <PianoKeyboard
        range="synth"
        octaves={isPro ? proOctaves : 1}
        scale={isPro ? proScale : 'free'}
        scaleLock={isPro && proScale !== 'free' && proScaleLock}
        externalActiveNotes={activeNotes}
        onNoteOn={handleNoteOn}
        onNoteOff={handleNoteOff}
      />
    </section>
  );
}
