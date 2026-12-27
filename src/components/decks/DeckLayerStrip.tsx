import { RotateCcw, VolumeX, X } from 'lucide-react';
import { BandMemberMeta, layersForMember } from '../../core/models';
import type { BandMember } from '../../core/types';
import { TrackLayerDisplay } from '../../state/displayHelpers';
import { useStudio } from '../../state/StudioContext';

export interface DeckLayerStripProps {
  member: 'bassBear' | 'synthUnicorn';
}

export function DeckLayerStrip({ member }: DeckLayerStripProps) {
  const { project, toggleLayerMuteAction, deleteLayerAction } = useStudio();

  const layers = layersForMember(project, member);
  if (layers.length === 0) return null;

  return (
    <div
      className="layer-strip"
      role="region"
      aria-label={`${BandMemberMeta[member].displayName} recorded parts`}
    >
      <span className="layer-strip__label">Parts:</span>

      {layers.map((layer) => {
        const count = TrackLayerDisplay.noteCount(layer, project);
        const emoji = TrackLayerDisplay.emoji(
          layer,
          project.customSample?.emoji
        );
        const shortName = TrackLayerDisplay.pillName(layer);
        return (
          <div
            key={layer.id}
            className={`layer-pill ${layer.isMuted ? 'is-muted' : ''}`}
            style={{ ['--layer-color' as string]: layer.colorHex }}
          >
            <button
              type="button"
              className="layer-pill__toggle"
              onClick={() => toggleLayerMuteAction(member, layer.id)}
              title={
                layer.isMuted ? `Unmute ${layer.name}` : `Mute ${layer.name}`
              }
            >
              <span className="layer-pill__dot" aria-hidden="true" />
              <span aria-hidden="true">{emoji}</span>
              <span>
                {shortName} ({count})
              </span>
              {layer.isMuted && (
                <VolumeX size={12} strokeWidth={2.8} color="#BE123C" />
              )}
            </button>

            <button
              type="button"
              className="layer-pill__del"
              onClick={() => deleteLayerAction(member, layer.id)}
              aria-label={`Delete ${layer.name}`}
              title={`Delete ${layer.name}`}
            >
              <X size={11} strokeWidth={3} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function DeckEditButton({
  member,
  label,
}: {
  member: BandMember;
  label?: string;
}) {
  const { openTrackEditor } = useStudio();
  const displayLabel =
    label ?? (member === 'sillyParrot' ? 'Edit Clips' : 'Edit Notes');
  return (
    <button
      type="button"
      className="chunky-btn chunky-btn--sm"
      style={{
        ['--btn-fill' as string]: '#E9D5FF',
        ['--btn-fg' as string]: '#3B0764',
      }}
      onClick={() => openTrackEditor(member)}
      aria-label={`Edit ${BandMemberMeta[member].displayName} track`}
    >
      <span aria-hidden="true">✏️</span>
      <span>{displayLabel}</span>
    </button>
  );
}

export function DeckUndoButton({ member }: { member: BandMember }) {
  const { canUndo, undoMember } = useStudio();
  const enabled = canUndo(member);
  return (
    <button
      type="button"
      className="chunky-btn chunky-btn--sm"
      style={{
        ['--btn-fill' as string]: '#BFDBFE',
        ['--btn-fg' as string]: '#1E3A8A',
      }}
      onClick={() => undoMember(member)}
      disabled={!enabled}
      aria-label={`Undo last ${BandMemberMeta[member].shortName} change`}
    >
      <RotateCcw size={13} strokeWidth={2.8} />
      <span>Undo</span>
    </button>
  );
}
