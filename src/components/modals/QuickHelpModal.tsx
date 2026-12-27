import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { useStudio } from '../../state/StudioContext';

const TEST_CHIME_NOTES = [72, 76, 79] as const; // C5, E5, G5

export function QuickHelpModal() {
  const { modals, closeAllModals, audioEngine } = useStudio();
  const [soundStatus, setSoundStatus] = useState<string | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    if (!modals.helpOpen) {
      setSoundStatus(null);
      for (const t of timersRef.current) {
        window.clearTimeout(t);
      }
      timersRef.current = [];
    }
  }, [modals.helpOpen]);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) {
        window.clearTimeout(t);
      }
      timersRef.current = [];
    };
  }, []);

  if (!modals.helpOpen) return null;

  const handleTestSound = async () => {
    for (const t of timersRef.current) {
      window.clearTimeout(t);
    }
    timersRef.current = [];

    try {
      await audioEngine.unlock();
    } catch {
      // Ignore unlock rejection
    }

    const ctxState = audioEngine.getAudioContextState?.();
    TEST_CHIME_NOTES.forEach((midi, idx) => {
      const startTimer = window.setTimeout(() => {
        audioEngine.noteOn('synthUnicorn', midi, 108, 'kalimbaBell');
        const stopTimer = window.setTimeout(() => {
          audioEngine.noteOff('synthUnicorn', midi);
        }, 280);
        timersRef.current.push(stopTimer);
      }, idx * 120);
      timersRef.current.push(startTimer);
    });

    if (ctxState === 'suspended' || ctxState === 'interrupted') {
      setSoundStatus(
        'Tap Test Sound one more time to wake audio, and check your phone volume or Bluetooth speakers.'
      );
    } else {
      setSoundStatus(
        'Chime played! Sound is ready (works even with iPhone Silent Mode on).'
      );
    }
  };

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Help and Sound Check"
      onClick={closeAllModals}
    >
      <div
        className="studio-modal"
        style={{ maxWidth: 640 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">❓</span> Quick Guide &amp; Sound Check
          </h2>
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

        <div className="studio-modal__body">
          {/* 3 Visual Steps */}
          <div className="help-steps-grid">
            <div className="help-step-card" style={{ background: '#DCFCE7' }}>
              <span className="help-step-card__num">1</span>
              <span className="help-step-card__emoji" aria-hidden="true">
                🦖🐻🦄🦜
              </span>
              <strong className="help-step-card__title">Tap a Friend</strong>
              <p className="help-step-card__desc">
                Tap any bandmate onstage to switch between drums, bass, rainbow
                keys, and funny voices.
              </p>
            </div>

            <div className="help-step-card" style={{ background: '#FFE4E6' }}>
              <span className="help-step-card__num">2</span>
              <span className="help-step-card__emoji" aria-hidden="true">
                🔴🎵
              </span>
              <strong className="help-step-card__title">
                Hit Record to add parts
              </strong>
              <p className="help-step-card__desc">
                Count in 1-2-3-4 and play along to layer beats, grooves, or
                silly voices onto the 4-bar loop.
              </p>
            </div>

            <div className="help-step-card" style={{ background: '#EDE9FE' }}>
              <span className="help-step-card__num">3</span>
              <span className="help-step-card__emoji" aria-hidden="true">
                🎹🎓
              </span>
              <strong className="help-step-card__title">
                Try Free Play &amp; Practice
              </strong>
              <p className="help-step-card__desc">
                Jam freely with Auto-Chords &amp; loops in Free Play, or play
                guided songs and missions in Practice.
              </p>
            </div>
          </div>

          {/* Interactive Sound Check & iPhone/iPad Silent Mode Tip */}
          <div className="modal-section-card" style={{ background: '#EFF6FF' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: '1 1 240px' }}>
                <strong
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '1.02rem',
                    display: 'block',
                  }}
                >
                  🔊 Sound Check
                </strong>
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: '#334155',
                    lineHeight: 1.4,
                  }}
                >
                  No sound? Turn up media volume and check Bluetooth devices.
                  Little Jam Studio automatically plays through iPhone Silent
                  Mode in Safari.
                </p>
              </div>

              <button
                type="button"
                className="chunky-btn"
                style={{
                  ['--btn-fill' as string]: '#4ADE80',
                  ['--btn-fg' as string]: '#1E2338',
                }}
                onClick={() => void handleTestSound()}
              >
                <Volume2 size={16} strokeWidth={2.8} />
                <span>Test Sound</span>
              </button>
            </div>

            {soundStatus && (
              <div className="deck-status-pill deck-status-pill--good">
                {soundStatus}
              </div>
            )}
          </div>

          {/* Desktop Keyboard Shortcuts */}
          <div className="modal-section-card help-shortcuts-card">
            <strong
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '0.96rem',
              }}
            >
              ⌨️ Keyboard Shortcuts
            </strong>
            <div className="help-shortcuts-row">
              <span className="help-kbd-chip">
                <kbd>Space</kbd> Play / Stop
              </span>
              <span className="help-kbd-chip">
                <kbd>1–4</kbd> Drum Pads
              </span>
              <span className="help-kbd-chip">
                <kbd>A–K</kbd> Piano Keys
              </span>
              <span className="help-kbd-chip">
                <kbd>Esc</kbd> Close Popup
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
