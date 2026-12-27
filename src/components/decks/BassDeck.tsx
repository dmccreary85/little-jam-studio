import { useCallback } from 'react';
import { Circle, Square, Trash2 } from 'lucide-react';
import { useStudio } from '../../state/StudioContext';
import {
  DeckEditButton,
  DeckLayerStrip,
  DeckUndoButton,
} from './DeckLayerStrip';
import { PianoKeyboard } from './PianoKeyboard';

export function BassDeck() {
  const {
    project,
    audioSnapshot,
    activeNotes,
    triggerNoteOn,
    triggerNoteOff,
    triggerFourBarRecord,
    clearMemberTrack,
  } = useStudio();

  const isRec = audioSnapshot.recordingMember === 'bassBear';
  const noteCount = project.bassNotes.length;
  const hasLayers = project.bassLayers.length > 0;
  const isEmpty = noteCount === 0 && !hasLayers;

  const handleNoteOn = useCallback(
    (midi: number) => {
      triggerNoteOn('bassBear', midi, 112);
    },
    [triggerNoteOn]
  );

  const handleNoteOff = useCallback(
    (midi: number) => {
      triggerNoteOff('bassBear', midi);
    },
    [triggerNoteOff]
  );

  return (
    <section className="deck-card" aria-label="Bass Bear Deck">
      <div className="deck-header">
        <div className="deck-header__left">
          <div className="deck-header__title">
            <span aria-hidden="true">🐻</span>
            <span>Bass Bear</span>
          </div>

          {isRec ? (
            <span className="deck-status-pill deck-status-pill--live">
              {audioSnapshot.countInBeat !== null
                ? `● Count ${audioSnapshot.countInBeat}...`
                : `● Bar ${audioSnapshot.currentBar + 1}/4 · ${audioSnapshot.recordingNoteCount} ${
                    audioSnapshot.recordingNoteCount === 1 ? 'note' : 'notes'
                  }`}
            </span>
          ) : (
            <span
              className={`deck-status-pill ${
                noteCount > 0 ? 'deck-status-pill--warm' : ''
              }`}
            >
              {noteCount === 0
                ? 'Ready to groove!'
                : `${noteCount} ${noteCount === 1 ? 'note' : 'notes'}`}
            </span>
          )}
        </div>

        <div className="deck-header__actions">
          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: isRec ? '#F97316' : '#FF5E7E',
              ['--btn-fg' as string]: '#FFFFFF',
            }}
            onClick={() => triggerFourBarRecord('bassBear')}
          >
            {isRec ? (
              <Square size={12} fill="currentColor" strokeWidth={2.5} />
            ) : (
              <Circle size={12} fill="currentColor" strokeWidth={2.5} />
            )}
            <span>{isRec ? 'Done' : hasLayers ? 'Add a Part' : 'Record'}</span>
          </button>

          <DeckEditButton member="bassBear" label="Edit Notes" />
          <DeckUndoButton member="bassBear" />

          <button
            type="button"
            className="chunky-btn chunky-btn--sm"
            style={{
              ['--btn-fill' as string]: '#FFE4E6',
              ['--btn-fg' as string]: '#BE123C',
            }}
            onClick={() => clearMemberTrack('bassBear')}
            disabled={isEmpty}
          >
            <Trash2 size={13} strokeWidth={2.6} />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <DeckLayerStrip member="bassBear" />

      <PianoKeyboard
        range="bass"
        externalActiveNotes={activeNotes}
        onNoteOn={handleNoteOn}
        onNoteOff={handleNoteOff}
      />
    </section>
  );
}
