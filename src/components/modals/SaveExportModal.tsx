import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Save } from 'lucide-react';
import { getStorageMode, type StorageMode } from '../../core/storage';
import { useStudio } from '../../state/StudioContext';

function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'little-jam-song'}.wav`;
}

export function SaveExportModal() {
  const {
    modals,
    closeAllModals,
    project,
    setTitle,
    saveCurrentSongToLibrary,
    bounceCurrentSongWav,
  } = useStudio();

  const [draftTitle, setDraftTitle] = useState(project.title);
  const [didSave, setDidSave] = useState(false);
  const [isBouncing, setIsBouncing] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>(() =>
    getStorageMode()
  );

  useEffect(() => {
    if (!modals.saveOpen) return;
    setDraftTitle(project.title);
    setDidSave(false);
    setExportNotice(null);
    setExportError(null);
    setStorageMode(getStorageMode());
  }, [modals.saveOpen, project.title]);

  if (!modals.saveOpen) return null;

  const isMemoryOnly = storageMode === 'memory';

  const handleSaveDevice = async () => {
    setExportError(null);
    const cleaned = draftTitle.trim() || 'New Song';
    setTitle(cleaned);
    try {
      const saved = await saveCurrentSongToLibrary(cleaned);
      setDraftTitle(saved.title);
      setStorageMode(getStorageMode());
      setDidSave(true);
    } catch {
      setExportError('Could not save on this device right now.');
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const handleDownloadOrShareWav = async () => {
    if (isBouncing) return;
    setExportError(null);
    setExportNotice(null);
    setIsBouncing(true);

    const cleaned = draftTitle.trim() || project.title || 'Little Jam Song';
    setTitle(cleaned);
    const filename = slugifyFilename(cleaned);

    try {
      const wavBlob = await bounceCurrentSongWav();

      // Use Web Share API with file when supported (iPadOS / iOS / mobile Safari)
      const nav = typeof navigator !== 'undefined' ? navigator : undefined;
      if (
        nav &&
        typeof nav.share === 'function' &&
        typeof File === 'function'
      ) {
        const wavFile = new File([wavBlob], filename, { type: 'audio/wav' });
        const canShareFiles =
          typeof nav.canShare === 'function'
            ? nav.canShare({ files: [wavFile] })
            : false;

        if (canShareFiles) {
          try {
            await nav.share({
              title: cleaned,
              text: `Listen to "${cleaned}" made in Little Jam Studio!`,
              files: [wavFile],
            });
            setExportNotice(`🎉 Shared ${filename}!`);
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              return;
            }
            // Fall through to direct download
          }
        }
      }

      triggerDownload(wavBlob, filename);
      setExportNotice(`🎧 Downloaded ${filename} (8-bar stereo WAV)!`);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `Could not bounce audio: ${err.message}`
          : 'Could not bounce audio right now.'
      );
    } finally {
      setIsBouncing(false);
    }
  };

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Save and Export Song"
      onClick={closeAllModals}
    >
      <div
        className="studio-modal"
        style={{ maxWidth: 520 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-modal__header">
          <h2 className="studio-modal__title">
            <span aria-hidden="true">💾</span> Save &amp; Share Song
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
          {isMemoryOnly && (
            <div className="save-storage-warning" role="alert">
              <span aria-hidden="true">⚠️</span>
              <span>
                Temporary session only (browser storage blocked) — Download the
                WAV to keep your song!
              </span>
            </div>
          )}

          <div className="modal-section-card">
            <label
              htmlFor="save-song-title-input"
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                fontSize: '0.95rem',
              }}
            >
              Song Name
            </label>
            <input
              id="save-song-title-input"
              type="text"
              value={draftTitle}
              onChange={(e) => {
                setDraftTitle(e.target.value);
                setDidSave(false);
              }}
              placeholder="Super Dino Jam"
              className="modal-text-input"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button
              type="button"
              className="chunky-btn chunky-btn--lg"
              style={{
                width: '100%',
                ['--btn-fill' as string]: didSave ? '#4ADE80' : '#86EFAC',
              }}
              onClick={() => void handleSaveDevice()}
            >
              {didSave ? (
                <CheckCircle2 size={19} strokeWidth={2.8} />
              ) : (
                <Save size={19} strokeWidth={2.6} />
              )}
              <span>
                {didSave
                  ? isMemoryOnly
                    ? 'Saved for This Session Only'
                    : 'Saved to This Device!'
                  : isMemoryOnly
                    ? '💾 Save for This Session'
                    : '💾 Save to This Device'}
              </span>
            </button>

            <button
              type="button"
              className="chunky-btn chunky-btn--lg"
              style={{
                width: '100%',
                ['--btn-fill' as string]: '#7DD3FC',
              }}
              disabled={isBouncing}
              onClick={() => void handleDownloadOrShareWav()}
            >
              <Download size={19} strokeWidth={2.6} />
              <span>
                {isBouncing
                  ? 'Mixing 8-Bar Stereo WAV...'
                  : '🎧 Download / Share Song (.wav)'}
              </span>
            </button>
          </div>

          {exportNotice && (
            <div className="deck-status-pill deck-status-pill--good">
              {exportNotice}
            </div>
          )}

          {exportError && (
            <div className="sampler-badge sampler-badge--error">
              ⚠️ {exportError}
            </div>
          )}

          <details className="save-sound-tip">
            <summary>🔇 No sound?</summary>
            <p>
              Check volume and switch off Silent Mode on iPhone/iPad.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}
