import { useState } from 'react';
import { getSfxPadsForVibe } from '../core/models';
import type { SfxPadId } from '../core/types';
import { useStudio } from '../state/StudioContext';

export function SfxGagStrip() {
  const { project, triggerSfx } = useStudio();
  const [poppedPad, setPoppedPad] = useState<SfxPadId | null>(null);

  const pads = getSfxPadsForVibe(project.vibe);

  const handleTap = (padId: SfxPadId) => {
    triggerSfx(padId);
    setPoppedPad(padId);
    window.setTimeout(() => {
      setPoppedPad((curr) => (curr === padId ? null : curr));
    }, 240);
  };

  return (
    <section className="sfx-strip" aria-label="Sound effects pads">
      <div className="sfx-strip__badge" aria-hidden="true">
        <span>{project.vibe === 'showtime' ? '🎭' : '🌿'}</span>
        <span>SFX</span>
      </div>

      <div className="sfx-strip__pads">
        {pads.map((pad) => {
          const isPopped = poppedPad === pad.id;
          return (
            <button
              key={pad.id}
              type="button"
              onClick={() => handleTap(pad.id)}
              className={`chunky-btn sfx-pad-btn ${isPopped ? 'is-popped' : ''}`}
              style={{ ['--btn-fill' as string]: pad.accentColorHex }}
            >
              <span aria-hidden="true">{pad.emoji}</span>
              <span>{pad.displayName}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
