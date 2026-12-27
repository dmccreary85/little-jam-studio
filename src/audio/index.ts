import type { IStudioAudioEngine } from '../core/audioContract';
import { WebStudioAudioEngine } from './WebStudioAudioEngine';

export { WebStudioAudioEngine, FourBarRecorder } from './WebStudioAudioEngine';
export {
  detectPitchHz,
  detectWindowPitchYin,
  autoTrimBounds,
  extractWaveformPeaks,
  sliceFloat32,
  normalizeAudio,
  trimQuickVoice,
  encodeWav,
  encodeWavBuffer,
  parseWavPcm,
  decodeWavOrAudio,
  computeLoopBoundsSec,
  midiToFrequency,
  frequencyToContinuousMidi,
  type PitchDetectionResult,
  type WindowPitchResult,
  type TrimBounds,
} from './SampleProcessor';
export {
  SynthEngine,
  createMasterBus,
  triggerDrum,
  triggerCountInClick,
  startMelodicVoice,
  scheduleMelodicNote,
  bassPatchForVibe,
  melodicPatchForSynthVoice,
  computeSamplerPlaybackRate,
  buildCustomSampleSlot,
  SAMPLER_MIN_RATE,
  SAMPLER_MAX_RATE,
  type MelodicPatch,
  type CustomSampleSlot,
} from './SynthEngine';
export {
  ParrotMixer,
  PARROT_FX_PITCH_CENTS,
  getParrotFxRate,
  getParrotTriggerBeats,
  scheduleParrotClipNode,
} from './ParrotMixer';
export { MicCapture, friendlyMicErrorMessage, normalizeMicRms } from './MicCapture';
export { MicPitchListener } from './MicPitchListener';
export { AssetPlayer } from './AssetPlayer';
export { bounceSongToWav, drumGrooveVelocity } from './SongBouncer';
export {
  IosAudioRouteUnlocker,
  getSilentWavDataUri,
  hasNavigatorAudioSession,
  isIOSLikeDevice,
  kickWebAudioContextSync,
  setPreferredAudioSession,
  type PreferredAudioSessionMode,
} from './iosAudioUnlock';

/**
 * Factory creating the full client-side Web Audio API studio engine.
 */
export function createStudioAudioEngine(): IStudioAudioEngine {
  return new WebStudioAudioEngine();
}
