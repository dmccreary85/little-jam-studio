import type { IStudioAudioEngine } from './core/audioContract';
import { StudioView } from './components/StudioView';
import { TopTransportBar } from './components/TopTransportBar';
import { FreePlayView } from './components/freeplay/FreePlayView';
import { PracticeHubView } from './components/practice/PracticeHubView';
import { QuickHelpModal } from './components/modals/QuickHelpModal';
import { SampleEditorModal } from './components/modals/SampleEditorModal';
import { SaveExportModal } from './components/modals/SaveExportModal';
import { SavedSamplesModal } from './components/modals/SavedSamplesModal';
import { SongsLibraryModal } from './components/modals/SongsLibraryModal';
import { TrackEditorModal } from './components/modals/TrackEditorModal';
import { StudioProvider, useStudio } from './state/StudioContext';

function StudioShell() {
  const {
    activeTab,
    studioTier,
    project,
    setProjectDirect,
    audioEngine,
    statusToast,
    dismissToast,
    producerState,
    startMission,
    freePlayLayers,
    setFreePlayLayers,
    handleSendFromFreePlay,
    handleSendFreePlayLayersToStudio,
    openSampleEditor,
    openSavedSamples,
  } = useStudio();

  return (
    <div
      className="studio-root"
      data-vibe={project.vibe}
      data-tier={studioTier}
    >
      <TopTransportBar />

      <main className="studio-main">
        {activeTab === 'studio' && <StudioView />}

        {activeTab === 'freePlay' && (
          <div className="studio-tab-frame">
            <FreePlayView
              vibe={project.vibe}
              project={project}
              onProjectChange={setProjectDirect}
              audioEngine={audioEngine}
              persistedLayers={freePlayLayers}
              onPersistedLayersChange={setFreePlayLayers}
              onSendToStudio={handleSendFromFreePlay}
              onSendLayersToStudio={handleSendFreePlayLayersToStudio}
              onOpenSampleEditor={() => openSampleEditor(project.customSample)}
              onOpenSavedSamples={openSavedSamples}
            />
          </div>
        )}

        {activeTab === 'practice' && (
          <div className="studio-tab-frame">
            <PracticeHubView
              vibe={project.vibe}
              studioTier={studioTier}
              audioEngine={audioEngine}
              completedMissions={producerState.completedMissionIds}
              onStartProducerMission={startMission}
            />
          </div>
        )}
      </main>

      {statusToast && (
        <div
          className={`studio-toast ${statusToast.actionLabel ? 'has-action' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span aria-hidden="true">✨</span>
          <span>{statusToast.message}</span>
          {statusToast.actionLabel && statusToast.onAction && (
            <button
              type="button"
              className="studio-toast__action"
              onClick={() => {
                const action = statusToast.onAction;
                dismissToast();
                action?.();
              }}
            >
              {statusToast.actionLabel}
            </button>
          )}
        </div>
      )}

      <SongsLibraryModal />
      <SaveExportModal />
      <TrackEditorModal />
      <SampleEditorModal />
      <SavedSamplesModal />
      <QuickHelpModal />
    </div>
  );
}

export interface AppProps {
  audioEngine?: IStudioAudioEngine;
}

export function App({ audioEngine }: AppProps = {}) {
  return (
    <StudioProvider audioEngine={audioEngine}>
      <StudioShell />
    </StudioProvider>
  );
}

export default App;
