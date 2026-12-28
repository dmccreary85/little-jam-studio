import { useCallback, useState } from 'react';
import { Circle, Square, Trash2 } from 'lucide-react';
import { getMasterFxSettings } from '../../core/models';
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

export function BassDeck() {
  const {
    studioTier,
    project,
    audioSnapshot,
    activeNotes,
    triggerNoteOn,
    triggerNoteOff,
    triggerFourBarRecord,
    clearMemberTrack,
    setMasterFxAction,
    setRecordQuantizeAction,
    proScale,
    setProScale,
    proScaleLock,
    setProScaleLock,
  } = useStudio();

  const [proOctaves, setProOctaves] = useState<1 | 2>(2);

  const isPro = studioTier === 'pro';
  const isRec = audioSnapshot.recordingMember === 'bassBear';
  const noteCount = project.bassNotes.length;
  const hasLayers = project.bassLayers.length > 0;
  const isEmpty = noteCount === 0 && !hasLayers;
  const fx = getMasterFxSettings(project);
  const recordQuantize = project.recordQuantize ?? 'off';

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

      <PianoKeyboard
        range="bass"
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
