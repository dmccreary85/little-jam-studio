import { Circle, Play, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import {
  ALL_PARROT_VOICE_FX,
  MAX_PARROT_CLIPS,
  ParrotVoiceFXMeta,
  TOTAL_LOOP_BEATS,
  getParrotFX,
  getParrotRepeatEveryBar,
  getParrotStartBeat,
  getSelectedParrotClip,
  hasRoomForParrotClip,
  wrappedBeat,
} from '../../core/models';
import { ParrotClipDisplay } from '../../state/displayHelpers';
import { useStudio } from '../../state/StudioContext';
import { DeckEditButton, DeckUndoButton } from './DeckLayerStrip';

const BAR_COUNT = 24;

export function ParrotDeck() {
  const {
    project,
    audioSnapshot,
    micLevel,
    liveWaveform,
    canUndo,
    toggleQuickParrotRecording,
    triggerFourBarRecord,
    selectParrotClipAction,
    setParrotStartBeatAction,
    setParrotRepeatEveryBarAction,
    setParrotFxAction,
    toggleParrotClipMuteAction,
    deleteParrotClipAction,
    previewParrotClipAction,
    clearMemberTrack,
  } = useStudio();

  const clips = project.parrotClips;
  const hasClips = clips.length > 0;
  const isFull = !hasRoomForParrotClip(project);
  const selectedClip = getSelectedParrotClip(project);
  const activeFx = getParrotFX(project);
  const activeStartBeat = getParrotStartBeat(project);
  const repeatEveryBar = getParrotRepeatEveryBar(project);
  const selectedSlot = ParrotClipDisplay.slotIndex(activeStartBeat);

  const isQuickRec =
    audioSnapshot.isRecordingParrot &&
    audioSnapshot.parrotRecordingMode === 'quick';
  const isSyncRec = audioSnapshot.recordingMember === 'sillyParrot';
  const isRecordingAny = isQuickRec || isSyncRec;
  const isWaitingForMic =
    isRecordingAny && audioSnapshot.isWaitingForMicPermission;
  const showUndo = hasClips || canUndo('sillyParrot');

  // Build 24 normalized visualizer bars
  const hasLiveWave = liveWaveform.some((v) => v > 0.02);
  const bars = Array.from({ length: BAR_COUNT }, (_, idx) => {
    if (hasLiveWave) {
      const mapped = Math.min(
        liveWaveform.length - 1,
        Math.floor((idx / BAR_COUNT) * liveWaveform.length)
      );
      return Math.max(0.12, Math.min(1, liveWaveform[mapped] ?? 0.12));
    }
    const norm = idx / BAR_COUNT;
    const phase = audioSnapshot.isPlaying ? audioSnapshot.currentBeat * 2.1 : 0;
    if (isRecordingAny && !isWaitingForMic) {
      return 0.25 + 0.55 * Math.abs(Math.sin(norm * Math.PI * 3 + phase));
    }
    if (hasClips) {
      return (
        0.18 +
        0.58 *
          Math.sin(norm * Math.PI) *
          Math.abs(Math.cos(norm * Math.PI * 5 + phase))
      );
    }
    return 0.14 + 0.12 * Math.sin(norm * Math.PI);
  });

  const placementSummary = repeatEveryBar
    ? 'Every bar!'
    : `Bar ${ParrotClipDisplay.slotName(selectedSlot)}`;

  return (
    <section className="deck-card" aria-label="Silly Parrot Voice Booth">
      {/* Header */}
      <div className="deck-header">
        <div className="deck-header__left">
          <div className="deck-header__title">
            <span aria-hidden="true">🦜</span>
            <span>Silly Parrot</span>
          </div>

          <span
            className={`deck-status-pill ${
              isWaitingForMic
                ? 'deck-status-pill--warm'
                : isRecordingAny
                  ? 'deck-status-pill--live'
                  : audioSnapshot.parrotIssue
                    ? 'sampler-badge--error'
                    : hasClips
                      ? 'deck-status-pill--good'
                      : ''
            }`}
          >
            {audioSnapshot.parrotIssue
              ? audioSnapshot.parrotIssue
              : isWaitingForMic
                ? '🎤 Ask a grown-up to tap Allow!'
                : isRecordingAny
                  ? '● Listening! Say something silly!'
                  : selectedClip
                    ? `${selectedClip.name} · ${placementSummary}`
                    : 'Tap Say Something! to talk or sing!'}
          </span>
        </div>

        {(hasClips || showUndo) && (
          <div className="deck-header__actions">
            {hasClips && (
              <button
                type="button"
                className="chunky-btn chunky-btn--sm"
                style={{ ['--btn-fill' as string]: '#BAE6FD' }}
                onClick={() => previewParrotClipAction()}
              >
                <Play size={12} fill="currentColor" strokeWidth={2.5} />
                <span>Test Voice</span>
              </button>
            )}

            {hasClips && <DeckEditButton member="sillyParrot" label="Edit Clips" />}
            {showUndo && <DeckUndoButton member="sillyParrot" />}

            {hasClips && (
              <button
                type="button"
                className="chunky-btn chunky-btn--sm"
                style={{
                  ['--btn-fill' as string]: '#FFE4E6',
                  ['--btn-fg' as string]: '#BE123C',
                }}
                onClick={() => clearMemberTrack('sillyParrot')}
              >
                <Trash2 size={13} strokeWidth={2.6} />
                <span>Clear</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Multi-Clip Voice Pills Strip (Up to 6 Clips) */}
      {hasClips && (
        <div
          className="parrot-clips-row"
          role="region"
          aria-label="Recorded Parrot voice clips"
        >
          <span
            className={`parrot-count-badge ${isFull ? 'is-full' : ''}`}
          >
            {clips.length}/{MAX_PARROT_CLIPS}
          </span>

          {clips.map((clip, idx) => {
            const color = ParrotClipDisplay.colorHex(idx);
            const isSelected = clip.id === project.selectedParrotClipID;
            return (
              <div
                key={clip.id}
                className={`parrot-clip-pill ${
                  isSelected ? 'is-selected' : ''
                } ${clip.isMuted ? 'is-muted' : ''}`}
                style={{ ['--clip-color' as string]: color }}
              >
                <button
                  type="button"
                  className="layer-pill__toggle"
                  onClick={() => selectParrotClipAction(clip.id)}
                  aria-pressed={isSelected}
                >
                  <span
                    className="layer-pill__dot"
                    style={{ background: color }}
                    aria-hidden="true"
                  />
                  <span aria-hidden="true">
                    {ParrotVoiceFXMeta[clip.fx].emoji}
                  </span>
                  <span>
                    {clip.name} · {ParrotClipDisplay.shortStartTag(clip)}
                  </span>
                </button>

                <button
                  type="button"
                  className="layer-pill__del"
                  onClick={() => toggleParrotClipMuteAction(clip.id)}
                  aria-label={
                    clip.isMuted ? `Unmute ${clip.name}` : `Mute ${clip.name}`
                  }
                  title={clip.isMuted ? 'Unmute' : 'Mute'}
                >
                  {clip.isMuted ? (
                    <VolumeX size={11} strokeWidth={2.8} color="#BE123C" />
                  ) : (
                    <Volume2 size={11} strokeWidth={2.8} />
                  )}
                </button>

                <button
                  type="button"
                  className="layer-pill__del"
                  onClick={() => deleteParrotClipAction(clip.id)}
                  aria-label={`Delete ${clip.name}`}
                  title={`Delete ${clip.name}`}
                >
                  <X size={11} strokeWidth={3} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Booth Area */}
      <div className="parrot-booth-main">
        <div className="parrot-booth-upper">
          {/* Left: Say Something! + Sing Along + Live Mic Meter & Waveform */}
          <div className="parrot-rec-col">
            <div className="parrot-rec-buttons">
              <button
                type="button"
                className="chunky-btn parrot-hero-rec-btn"
                style={{
                  ['--btn-fill' as string]: isQuickRec
                    ? '#EF4444'
                    : isFull
                      ? '#94A3B8'
                      : '#FF6B6B',
                  ['--btn-fg' as string]: '#FFFFFF',
                }}
                onClick={() => void toggleQuickParrotRecording()}
              >
                <span style={{ fontSize: '1.35rem' }} aria-hidden="true">
                  {isQuickRec ? '⏹' : '🎙️'}
                </span>
                <span className="parrot-hero-rec-btn__text">
                  <span>
                    {isQuickRec && isWaitingForMic
                      ? 'Allow Mic...'
                      : isQuickRec
                        ? 'Done!'
                        : 'Say Something!'}
                  </span>
                  <span className="parrot-hero-rec-btn__sub">
                    {isQuickRec && isWaitingForMic
                      ? 'Ask a grown-up to tap Allow'
                      : isQuickRec
                        ? 'Tap when finished'
                        : isFull
                          ? '6/6 full · delete a clip'
                          : 'Roar, sing or giggle!'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                className="chunky-btn parrot-hero-rec-btn"
                style={{
                  justifyContent: 'center',
                  ['--btn-fill' as string]: isSyncRec
                    ? '#F97316'
                    : 'var(--card-secondary)',
                  ['--btn-fg' as string]: isSyncRec
                    ? '#FFFFFF'
                    : 'var(--ink)',
                }}
                onClick={() => triggerFourBarRecord('sillyParrot')}
              >
                {isSyncRec ? (
                  <Square size={14} fill="currentColor" strokeWidth={2.5} />
                ) : (
                  <Circle size={14} fill="currentColor" strokeWidth={2.5} />
                )}
                <span className="parrot-hero-rec-btn__text">
                  <span>
                    {isSyncRec && isWaitingForMic
                      ? 'Allow Mic...'
                      : isSyncRec
                        ? 'Stop'
                        : 'Sing Along'}
                  </span>
                  <span className="parrot-hero-rec-btn__sub">
                    {isSyncRec && isWaitingForMic
                      ? 'Ask a grown-up'
                      : isSyncRec
                        ? audioSnapshot.countInBeat !== null
                          ? `Count ${audioSnapshot.countInBeat}...`
                          : `Bar ${audioSnapshot.currentBar + 1} of 4`
                        : 'With the beat'}
                  </span>
                </span>
              </button>
            </div>

            <div
              className={`parrot-wave-booth ${
                isRecordingAny ? 'is-recording' : ''
              }`}
              aria-label="Live microphone visualizer"
            >
              <div className="parrot-mic-col">
                <div className="parrot-mic-tube">
                  <div
                    className="parrot-mic-tube__fill"
                    style={{
                      height: `${Math.round(
                        Math.min(
                          1,
                          Math.max(
                            isRecordingAny && !isWaitingForMic ? 0.14 : 0.05,
                            micLevel
                          )
                        ) * 100
                      )}%`,
                    }}
                  />
                </div>
                <span
                  style={{
                    fontSize: '0.58rem',
                    fontWeight: 900,
                    color: 'var(--text-secondary)',
                  }}
                >
                  MIC
                </span>
              </div>

              <div className="parrot-wave-bars">
                {bars.map((val, idx) => (
                  <span
                    key={idx}
                    className="parrot-wave-bar"
                    style={{
                      height: `${Math.round(val * 86)}%`,
                      background: isRecordingAny
                        ? '#FF5E7E'
                        : hasClips
                          ? '#38BDF8'
                          : 'rgba(30, 35, 56, 0.2)',
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Right: 4 Funny Voice FX Buttons */}
          <div className="parrot-fx-col">
            <div
              className="parrot-fx-grid"
              role="radiogroup"
              aria-label="Parrot Voice FX"
            >
              {ALL_PARROT_VOICE_FX.map((fx) => {
                const meta = ParrotVoiceFXMeta[fx];
                const isSelected = activeFx === fx;
                return (
                  <button
                    key={fx}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`chunky-btn parrot-fx-btn ${
                      isSelected ? 'is-pressed' : ''
                    }`}
                    style={{
                      ['--btn-fill' as string]: isSelected
                        ? ParrotClipDisplay.fxColor(fx)
                        : 'var(--card-secondary)',
                    }}
                    onClick={() => setParrotFxAction(fx)}
                  >
                    <span style={{ fontSize: '1.25rem' }} aria-hidden="true">
                      {meta.emoji}
                    </span>
                    <span>{ParrotClipDisplay.fxShortName(fx)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom: 8-Slot Start At Placement Bar + Every Bar Toggle (hidden until clips exist) */}
        {hasClips && (
          <div className="parrot-placement-row">
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
              }}
            >
              Start at:
            </span>

            <div
              className="parrot-timeline-strip"
              role="group"
              aria-label="Parrot clip start position across 4 bars"
            >
              {/* Background blocks for all clips */}
              {clips.map((clip, idx) => {
                const color = ParrotClipDisplay.colorHex(idx);
                const isSelected = clip.id === project.selectedParrotClipID;
                if (!isSelected && clip.isMuted) return null;
                const blocks = ParrotClipDisplay.clipBlocks(clip, project.bpm);
                return blocks.map((b, bIdx) => (
                  <div
                    key={`${clip.id}-${bIdx}`}
                    className="parrot-timeline-block"
                    style={{
                      left: `${(b.start / TOTAL_LOOP_BEATS) * 100}%`,
                      width: `${Math.max(5, (b.length / TOTAL_LOOP_BEATS) * 100)}%`,
                      background: isSelected
                        ? clip.isMuted
                          ? `${color}44`
                          : color
                        : `${color}4D`,
                      border: isSelected
                        ? `2px ${clip.isMuted ? 'dashed' : 'solid'} rgba(255,255,255,0.85)`
                        : `1.5px solid ${color}`,
                      zIndex: isSelected ? 1 : 0,
                    }}
                  />
                ));
              })}

              {/* 8 Half-Bar Slot Buttons */}
              {Array.from({ length: ParrotClipDisplay.slotCount }, (_, slot) => {
                const isDownbeat = slot % 2 === 0;
                const isSelected = slot === selectedSlot;
                const name = ParrotClipDisplay.slotName(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    className={`parrot-slot-btn ${
                      isDownbeat ? 'is-downbeat' : ''
                    } ${isSelected ? 'is-selected' : ''}`}
                    onClick={() =>
                      setParrotStartBeatAction(slot * ParrotClipDisplay.slotBeats)
                    }
                    aria-pressed={isSelected}
                    aria-label={`Start at Bar ${name}`}
                  >
                    {isDownbeat ? `Bar ${name}` : name}
                  </button>
                );
              })}

              {/* Live Playhead */}
              {audioSnapshot.isPlaying && audioSnapshot.countInBeat === null && (
                <div
                  className="parrot-playhead-line"
                  style={{
                    left: `${
                      (wrappedBeat(audioSnapshot.currentBeat) /
                        TOTAL_LOOP_BEATS) *
                      100
                    }%`,
                  }}
                />
              )}
            </div>

            <button
              type="button"
              className={`chunky-btn chunky-btn--sm ${
                repeatEveryBar ? 'is-pressed' : ''
              }`}
              style={{
                ['--btn-fill' as string]: repeatEveryBar
                  ? '#2DD4BF'
                  : 'var(--card-secondary)',
              }}
              onClick={() => setParrotRepeatEveryBarAction(!repeatEveryBar)}
              aria-pressed={repeatEveryBar}
            >
              <span aria-hidden="true">🔁</span>
              <span>Every Bar</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
