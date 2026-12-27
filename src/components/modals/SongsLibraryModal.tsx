import { Play, Trash2 } from 'lucide-react';
import {
  ALL_BAND_MEMBERS,
  BandVibeMeta,
  STARTER_GROOVES,
  songHasContentForMember,
} from '../../core/models';
import type { SongProject, StarterGroove } from '../../core/types';
import { useStudio } from '../../state/StudioContext';

const STARTER_STYLE: Record<StarterGroove, { emoji: string; color: string }> = {
  dinoStomp: { emoji: '🦖', color: '#86EFAC' },
  spaceFunk: { emoji: '🚀', color: '#7DD3FC' },
  unicornPop: { emoji: '🦄', color: '#E9D5FF' },
  cozyMarimba: { emoji: '🌿', color: '#FDE68A' },
};

const ORDERED_STARTERS: readonly StarterGroove[] = [
  'dinoStomp',
  'spaceFunk',
  'unicornPop',
  'cozyMarimba',
];

function bandmatesSummary(song: SongProject): string {
  const count = ALL_BAND_MEMBERS.filter((m) =>
    songHasContentForMember(song, m)
  ).length;
  return count === 1 ? '1 bandmate' : `${count} bandmates`;
}

export function SongsLibraryModal() {
  const {
    modals,
    closeAllModals,
    savedSongs,
    loadStarterGroove,
    loadSavedSongById,
    deleteSavedSongById,
  } = useStudio();

  if (!modals.songsOpen) return null;

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Songs and Starters Library"
      onClick={closeAllModals}
    >
      <div className="studio-modal" onClick={(e) => e.stopPropagation()}>
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">🎵</span> Songs &amp; Starters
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
          {/* 4 Curated Starters */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.12rem' }}>
                ✨ 4 Starter Grooves
              </strong>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#535A7A' }}>
                Instant 4-Bar Jams
              </span>
            </div>

            <div className="starters-grid">
              {ORDERED_STARTERS.map((groove) => {
                const info = STARTER_GROOVES[groove];
                const style = STARTER_STYLE[groove];
                return (
                  <button
                    key={groove}
                    type="button"
                    className="chunky-btn"
                    style={{
                      height: 'auto',
                      padding: 14,
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      gap: 6,
                      textAlign: 'left',
                      ['--btn-fill' as string]: style.color,
                      ['--btn-radius' as string]: '18px',
                    }}
                    onClick={() => {
                      loadStarterGroove(groove);
                      closeAllModals();
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontSize: '1.6rem' }} aria-hidden="true">
                        {style.emoji}
                      </span>
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.75)',
                          fontSize: '0.74rem',
                        }}
                      >
                        {info.bpm} BPM
                      </span>
                    </div>
                    <div style={{ fontSize: '1.08rem' }}>{info.displayName}</div>
                    <div
                      style={{
                        fontFamily: 'var(--font-body)',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        opacity: 0.82,
                      }}
                    >
                      {info.vibe === 'showtime'
                        ? '🎭 Showtime Vibe'
                        : '🌿 Cozy Craft Vibe'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved Browser Songs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.12rem' }}>
                💾 Saved Songs
              </strong>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#535A7A' }}>
                {savedSongs.length} saved on this device
              </span>
            </div>

            {savedSongs.length === 0 ? (
              <div
                className="modal-section-card"
                style={{
                  alignItems: 'center',
                  textAlign: 'center',
                  borderStyle: 'dashed',
                  padding: 24,
                }}
              >
                <span style={{ fontSize: '2rem' }}>🎵</span>
                <strong style={{ fontFamily: 'var(--font-display)' }}>
                  No saved songs yet!
                </strong>
                <span style={{ color: '#535A7A', fontWeight: 700, fontSize: '0.86rem' }}>
                  Build a groove and tap 💾 Save in the top bar to keep it on this
                  device.
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {savedSongs.map((song) => (
                  <div
                    key={song.id}
                    style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                  >
                    <button
                      type="button"
                      className="chunky-btn"
                      style={{
                        flex: 1,
                        height: 'auto',
                        padding: '11px 14px',
                        justifyContent: 'space-between',
                        textAlign: 'left',
                      }}
                      onClick={() => {
                        void loadSavedSongById(song.id).then(() => {
                          closeAllModals();
                        });
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
                        <span style={{ fontSize: '1.4rem' }} aria-hidden="true">
                          {song.vibe === 'showtime' ? '🎭' : '🌿'}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: '0.98rem',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {song.title}
                          </div>
                          <div
                            style={{
                              fontFamily: 'var(--font-body)',
                              fontSize: '0.76rem',
                              fontWeight: 800,
                              color: '#535A7A',
                            }}
                          >
                            {Math.round(song.bpm)} BPM ·{' '}
                            {BandVibeMeta[song.vibe].displayName} ·{' '}
                            {bandmatesSummary(song)}
                          </div>
                        </div>
                      </div>
                      <Play
                        size={18}
                        fill="#FF5E7E"
                        color="#1E2338"
                        strokeWidth={2}
                      />
                    </button>

                    <button
                      type="button"
                      className="chunky-btn"
                      style={{
                        width: 46,
                        height: 54,
                        padding: 0,
                        ['--btn-fill' as string]: '#FFE4E6',
                        ['--btn-fg' as string]: '#BE123C',
                      }}
                      onClick={() => void deleteSavedSongById(song.id)}
                      aria-label={`Delete ${song.title}`}
                    >
                      <Trash2 size={16} strokeWidth={2.6} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
