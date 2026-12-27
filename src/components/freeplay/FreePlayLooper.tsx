import { TOTAL_LOOP_BEATS } from '../../core/models';
import type { FreePlayLayer, NoteEvent } from '../../core/types';

export const FREEPLAY_MAX_LAYERS = 6;

export const FREEPLAY_LAYER_COLORS: readonly string[] = [
  '#FF5E7E', // Coral Pink
  '#F59E0B', // Amber Gold
  '#0EA5E9', // Sky Blue
  '#10B981', // Emerald
  '#A855F7', // Vivid Purple
  '#F97316', // Tangerine
];

export interface FreePlayLooperProps {
  layers: readonly FreePlayLayer[];
  liveRecordingNotes: readonly NoteEvent[];
  liveRecordingColor: string;
  isPlaying: boolean;
  isRecording: boolean;
  countInBeat: number | null;
  currentBeat: number;
  bpm: number;
  activeLayerIds: ReadonlySet<string>;
  canUndo?: boolean;
  onTogglePlay: () => void;
  onToggleRecord: () => void;
  onUndoLayer: () => void;
  onClearAll: () => void;
  onToggleMuteLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onSendToStudio: () => void;
}

const ROLL_MIN_MIDI = 36;
const ROLL_MAX_MIDI = 84;

function noteTopPercent(midiNote: number): number {
  const clamped = Math.min(ROLL_MAX_MIDI, Math.max(ROLL_MIN_MIDI, midiNote));
  const norm = (clamped - ROLL_MIN_MIDI) / (ROLL_MAX_MIDI - ROLL_MIN_MIDI);
  // High notes near top (14%), low notes near bottom (82%)
  return 82 - norm * 68;
}

export function FreePlayLooper({
  layers,
  liveRecordingNotes,
  liveRecordingColor,
  isPlaying,
  isRecording,
  countInBeat,
  currentBeat,
  bpm,
  activeLayerIds,
  canUndo,
  onTogglePlay,
  onToggleRecord,
  onUndoLayer,
  onClearAll,
  onToggleMuteLayer,
  onDeleteLayer,
  onSendToStudio,
}: FreePlayLooperProps) {
  const isCountingIn = countInBeat !== null;
  const isRecordingOrCounting = isRecording || isCountingIn;
  const totalNotes = layers.reduce((sum, layer) => sum + layer.notes.length, 0);
  const canSend = totalNotes > 0 || (isRecording && liveRecordingNotes.length > 0);
  const canRecordMore = layers.length < FREEPLAY_MAX_LAYERS || isRecordingOrCounting;
  const undoEnabled = canUndo ?? layers.length > 0;

  const currentBar = Math.min(4, Math.floor(currentBeat / 4) + 1);
  const currentBeatInBar = Math.min(4, Math.floor(currentBeat % 4) + 1);
  const playheadPercent = Math.min(
    100,
    Math.max(0, (currentBeat / TOTAL_LOOP_BEATS) * 100)
  );

  return (
    <section className="fp-card fp-looper-card" aria-label="4-Bar Loop Station">
      {/* Top Transport & Send Bar */}
      <div className="fp-looper-header">
        <div className="fp-looper-transport">
          <span className="fp-looper-title-pill">
            <span>🔁 4-Bar Looper</span>
            <span style={{ opacity: 0.72, fontSize: '0.78rem' }}>
              {layers.length}/{FREEPLAY_MAX_LAYERS} · {Math.round(bpm)} BPM
            </span>
          </span>

          <button
            type="button"
            className={`fp-btn fp-btn-sm fp-looper-play${isPlaying ? ' is-playing is-active' : ''}`}
            onClick={onTogglePlay}
          >
            {isPlaying ? '⏹ Stop Loop' : '▶ Play Loop'}
          </button>

          <button
            type="button"
            className={`fp-btn fp-btn-sm fp-looper-rec${
              isRecordingOrCounting ? ' is-recording is-active' : ''
            }`}
            disabled={!canRecordMore}
            onClick={onToggleRecord}
            title={
              !canRecordMore
                ? 'All 6 layers full! Tap × on a layer to make room.'
                : isRecordingOrCounting
                  ? 'Finish and keep this recorded layer'
                  : isPlaying
                    ? 'Play along to add another layer to your loop'
                    : '4-beat count-in, then record 4 bars'
            }
          >
            {isCountingIn
              ? `🔴 Count-in ${countInBeat}...`
              : isRecording
                ? `⏹ Keep Layer (${liveRecordingNotes.length})`
                : isPlaying || layers.length > 0
                  ? '🔴 Add a Layer'
                  : '🔴 Rec Layer'}
          </button>

          <button
            type="button"
            className="fp-btn fp-btn-sm"
            onClick={onUndoLayer}
            disabled={!undoEnabled}
            title="Undo last layer change"
          >
            ↩ Undo
          </button>

          <button
            type="button"
            className="fp-btn fp-btn-sm"
            onClick={onClearAll}
            disabled={layers.length === 0 && !isRecordingOrCounting}
            title="Clear all loop layers (Undo brings them back)"
          >
            Clear All
          </button>
        </div>

        <button
          type="button"
          className="fp-btn fp-btn-sm fp-looper-send"
          disabled={!canSend}
          onClick={onSendToStudio}
        >
          🎸 Send to Band
        </button>
      </div>

      {/* Visual Mini Piano-Roll Strip (Bars 1-4) */}
      <div className="fp-roll-wrap" aria-label="Loop piano roll bars 1 to 4">
        <div className="fp-roll-beats" />
        <div className="fp-roll-grid">
          {[1, 2, 3, 4].map((barNum) => (
            <div key={barNum} className="fp-roll-bar-col">
              <span className="fp-roll-bar-label">
                Bar {barNum}
                {isPlaying && currentBar === barNum ? ` · ${currentBeatInBar}` : ''}
              </span>
            </div>
          ))}
        </div>

        {/* Recorded layers */}
        {layers.map((layer) =>
          layer.notes.map((note) => {
            const leftPct = (note.startBeat / TOTAL_LOOP_BEATS) * 100;
            const widthPct = Math.max(
              1.4,
              Math.min(100 - leftPct, (note.durationBeats / TOTAL_LOOP_BEATS) * 100)
            );
            return (
              <div
                key={`${layer.id}-${note.id}`}
                className={`fp-roll-note${layer.isMuted ? ' is-muted' : ''}`}
                style={{
                  left: `${leftPct.toFixed(2)}%`,
                  width: `${widthPct.toFixed(2)}%`,
                  top: `${noteTopPercent(note.midiNote).toFixed(1)}%`,
                  background: layer.colorHex,
                }}
              />
            );
          })
        )}

        {/* Live notes currently being captured */}
        {isRecording &&
          liveRecordingNotes.map((note) => {
            const leftPct = (note.startBeat / TOTAL_LOOP_BEATS) * 100;
            const widthPct = Math.max(
              1.6,
              Math.min(100 - leftPct, (note.durationBeats / TOTAL_LOOP_BEATS) * 100)
            );
            return (
              <div
                key={`live-${note.id}`}
                className="fp-roll-note is-live-rec"
                style={{
                  left: `${leftPct.toFixed(2)}%`,
                  width: `${widthPct.toFixed(2)}%`,
                  top: `${noteTopPercent(note.midiNote).toFixed(1)}%`,
                  background: liveRecordingColor,
                }}
              />
            );
          })}

        {layers.length === 0 && !isRecordingOrCounting && (
          <div className="fp-roll-empty-hint">
            Tap 🔴 Rec Layer and play the rainbow keys to stack up to 6 layers!
          </div>
        )}

        {isPlaying && (
          <div
            className="fp-roll-playhead"
            style={{ left: `${playheadPercent.toFixed(2)}%` }}
          />
        )}

        {isCountingIn && (
          <div className="fp-roll-countin">
            <span>Get Ready!</span>
            <span className="fp-countin-num">{countInBeat}</span>
          </div>
        )}
      </div>

      {/* Individual Layer Pills */}
      {layers.length > 0 && (
        <div className="fp-layers-row">
          {layers.map((layer) => {
            const isSounding = !layer.isMuted && activeLayerIds.has(layer.id);
            return (
              <div
                key={layer.id}
                className={`fp-layer-pill${layer.isMuted ? ' is-muted' : ''}${
                  isSounding ? ' is-sounding' : ''
                }`}
              >
                <button
                  type="button"
                  className="fp-layer-toggle"
                  aria-pressed={layer.isMuted}
                  onClick={() => onToggleMuteLayer(layer.id)}
                  title={layer.isMuted ? 'Tap to unmute layer' : 'Tap to mute layer'}
                >
                  <span
                    className="fp-layer-dot"
                    style={{ background: layer.colorHex }}
                  />
                  <span>
                    {layer.emoji} {layer.name}
                  </span>
                  <span className="fp-layer-count">
                    {layer.isMuted ? '🔇' : `(${layer.notes.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  className="fp-layer-delete"
                  aria-label={`Delete ${layer.name}`}
                  onClick={() => onDeleteLayer(layer.id)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
