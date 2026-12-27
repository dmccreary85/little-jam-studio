import { useEffect, useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import { detectedNoteLabel } from '../../core/models';
import { useStudio } from '../../state/StudioContext';

const CARD_PASTELS = [
  '#FEF08A',
  '#BAE6FD',
  '#FBCFE8',
  '#BBF7D0',
  '#DDD6FE',
  '#FED7AA',
];

const QUICK_EMOJIS = ['🎤', '🐱', '🦖', '🤪', '🐶', '🚀', '🐸', '🥁'];

export function SavedSamplesModal() {
  const {
    modals,
    closeAllModals,
    project,
    savedSamples,
    selectSavedSamplePreset,
    renameCurrentSamplePreset,
    deleteSavedSamplePresetById,
    previewSavedSamplePreset,
    openSampleEditor,
    triggerNoteOn,
    triggerNoteOff,
  } = useStudio();

  const [draftName, setDraftName] = useState('');
  const [draftEmoji, setDraftEmoji] = useState('🎤');
  const [savedFlag, setSavedFlag] = useState(false);

  const currentSample = project.customSample;

  useEffect(() => {
    if (!modals.savedSamplesOpen) return;
    if (currentSample) {
      setDraftName(currentSample.name);
      setDraftEmoji(currentSample.emoji);
    } else {
      setDraftName('');
      setDraftEmoji('🎤');
    }
    setSavedFlag(false);
  }, [currentSample, modals.savedSamplesOpen]);

  if (!modals.savedSamplesOpen) return null;

  const handleRenameSave = async () => {
    await renameCurrentSamplePreset(draftName, draftEmoji);
    setSavedFlag(true);
  };

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="My Sounds Library"
      onClick={closeAllModals}
    >
      <div className="studio-modal" onClick={(e) => e.stopPropagation()}>
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">📂</span> My Sounds ({savedSamples.length})
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: '#FF3B5C',
                ['--btn-fg' as string]: '#FFFFFF',
              }}
              onClick={() => {
                closeAllModals();
                openSampleEditor(null);
              }}
            >
              🔴 Record New
            </button>
            <button
              type="button"
              className="chunky-btn chunky-btn--sm"
              style={{
                ['--btn-fill' as string]: '#1E2338',
                ['--btn-fg' as string]: '#FFFFFF',
              }}
              onClick={closeAllModals}
            >
              Done
            </button>
          </div>
        </div>

        <div className="studio-modal__body">
          {/* Active Custom Sample Card */}
          {currentSample && (
            <div
              className="modal-section-card"
              style={{ background: '#FFF1F2' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: '#FEF08A',
                      border: '2px solid #1E2338',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.5rem',
                    }}
                  >
                    {draftEmoji}
                  </span>
                  <div>
                    <strong style={{ fontFamily: 'var(--font-display)' }}>
                      Current Sound
                    </strong>
                    <div
                      style={{
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        color: '#535A7A',
                      }}
                    >
                      {detectedNoteLabel(currentSample)
                        ? `Tuned to ${detectedNoteLabel(currentSample)}`
                        : 'Musical'}{' '}
                      · {currentSample.durationSec.toFixed(1)}s
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="chunky-btn chunky-btn--sm"
                    style={{ ['--btn-fill' as string]: '#FEF08A' }}
                    onClick={() => {
                      closeAllModals();
                      openSampleEditor(currentSample);
                    }}
                  >
                    ✂️ Trim
                  </button>
                  <button
                    type="button"
                    className="chunky-btn chunky-btn--sm"
                    style={{ ['--btn-fill' as string]: '#BAE6FD' }}
                    onClick={() => {
                      triggerNoteOn('synthUnicorn', 60, 108, 'customSampler');
                      window.setTimeout(
                        () => triggerNoteOff('synthUnicorn', 60),
                        400
                      );
                    }}
                  >
                    <Play size={12} fill="currentColor" strokeWidth={2.5} />
                    <span>Preview</span>
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    setSavedFlag(false);
                  }}
                  placeholder="Cat Meow, Dino Roar..."
                  className="modal-text-input"
                  style={{ flex: '1 1 180px' }}
                />

                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      className={`chunky-btn chunky-btn--xs ${
                        draftEmoji === em ? 'is-pressed' : ''
                      }`}
                      style={{
                        width: 34,
                        padding: 0,
                        ['--btn-fill' as string]:
                          draftEmoji === em ? '#FDE047' : '#FFFFFF',
                      }}
                      onClick={() => {
                        setDraftEmoji(em);
                        setSavedFlag(false);
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="chunky-btn chunky-btn--sm"
                  style={{
                    ['--btn-fill' as string]: savedFlag ? '#4ADE80' : '#86EFAC',
                  }}
                  onClick={() => void handleRenameSave()}
                >
                  {savedFlag ? '✅ Saved!' : '💾 Save Name'}
                </button>
              </div>
            </div>
          )}

          {/* Saved Sounds Bank Grid */}
          {savedSamples.length === 0 ? (
            <div
              className="modal-section-card"
              style={{
                alignItems: 'center',
                textAlign: 'center',
                borderStyle: 'dashed',
                padding: 28,
              }}
            >
              <span style={{ fontSize: '2rem' }}>🐱 🦖 🤪</span>
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>
                No saved sounds yet!
              </strong>
              <span style={{ color: '#535A7A', fontWeight: 700, fontSize: '0.88rem' }}>
                Record a funny sound in Synth Unicorn or Sample Studio and save it
                here to play anytime!
              </span>
            </div>
          ) : (
            <div className="samples-grid">
              {savedSamples.map((sample, idx) => {
                const tint = CARD_PASTELS[idx % CARD_PASTELS.length];
                const isLive = project.customSample?.id === sample.id;
                const pitchLabel = detectedNoteLabel(sample);
                return (
                  <div
                    key={sample.id}
                    className="modal-section-card"
                    style={{
                      background: tint,
                      borderColor: isLive ? '#F43F5E' : '#1E2338',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <span
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          background: 'rgba(255,255,255,0.88)',
                          border: '1.8px solid #1E2338',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '1.5rem',
                          flexShrink: 0,
                        }}
                      >
                        {sample.emoji}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontFamily: 'var(--font-display)',
                            fontWeight: 700,
                            fontSize: '1rem',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {sample.name}
                        </div>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            fontWeight: 800,
                            color: 'rgba(30,35,56,0.75)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            flexWrap: 'wrap',
                          }}
                        >
                          {isLive && (
                            <span
                              style={{
                                background: '#F43F5E',
                                color: '#FFFFFF',
                                borderRadius: 999,
                                padding: '1px 6px',
                                fontSize: '0.64rem',
                              }}
                            >
                              LIVE
                            </span>
                          )}
                          <span>
                            {pitchLabel ?? 'Musical'} ·{' '}
                            {sample.durationSec.toFixed(1)}s
                          </span>
                          {sample.loopEnabled && <span>🔁 Loop</span>}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="chunky-btn chunky-btn--xs"
                        style={{
                          flex: 1,
                          ['--btn-fill' as string]: '#FFFFFF',
                        }}
                        onClick={() => void previewSavedSamplePreset(sample)}
                      >
                        <Play size={11} fill="currentColor" strokeWidth={2.5} />
                        <span>Preview</span>
                      </button>

                      <button
                        type="button"
                        className="chunky-btn chunky-btn--xs"
                        style={{
                          flex: 1,
                          ['--btn-fill' as string]: '#4ADE80',
                        }}
                        onClick={() => {
                          void selectSavedSamplePreset(sample).then(() => {
                            closeAllModals();
                          });
                        }}
                      >
                        🎹 Load
                      </button>

                      <button
                        type="button"
                        className="chunky-btn chunky-btn--xs"
                        style={{ ['--btn-fill' as string]: '#FEF08A' }}
                        onClick={() => {
                          closeAllModals();
                          openSampleEditor(sample);
                        }}
                        title={`Trim ${sample.name}`}
                      >
                        ✂️
                      </button>

                      <button
                        type="button"
                        className="chunky-btn chunky-btn--xs"
                        style={{
                          ['--btn-fill' as string]: '#FFE4E6',
                          ['--btn-fg' as string]: '#BE123C',
                        }}
                        onClick={() => void deleteSavedSamplePresetById(sample.id)}
                        aria-label={`Delete ${sample.name}`}
                      >
                        <Trash2 size={12} strokeWidth={2.6} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
