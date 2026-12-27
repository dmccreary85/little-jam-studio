import { ALL_SFX_PADS, CalloutMeta, SfxPadMeta, getSfxPadsForVibe } from '../core/models';
import type { BandVibe, CalloutId, SfxPadId } from '../core/types';
import { decodeWavOrAudio } from './SampleProcessor';

/**
 * Lazily fetches, decodes, and caches all 12 bundled SFX MP3s (`/assets/sfx/<name>.mp3`)
 * and 7 Australian TTS callouts (`/assets/callouts/<id>.mp3`) on demand with a non-blocking
 * cache so first taps stay snappy without eager startup fetches.
 */
export class AssetPlayer {
  private readonly cache = new Map<string, AudioBuffer>();
  private readonly inflight = new Map<string, Promise<AudioBuffer | null>>();
  private activeCalloutSource: AudioBufferSourceNode | null = null;
  private preloaded = false;
  private readonly preloadedVibes = new Set<BandVibe>();

  /** Non-blockingly warms the 6 SFX MP3s for the active vibe without fetching unused pads. */
  preloadVibe(ctx: AudioContext, vibe: BandVibe): void {
    if (this.preloadedVibes.has(vibe)) return;
    this.preloadedVibes.add(vibe);

    for (const pad of getSfxPadsForVibe(vibe)) {
      void this.loadUrl(ctx, pad.url);
    }
  }

  /** Kicks off background preload of all 12 SFX MP3s + 7 callouts without blocking UI. */
  preloadAll(ctx: AudioContext): void {
    if (this.preloaded) return;
    this.preloaded = true;

    for (const pad of ALL_SFX_PADS) {
      void this.loadUrl(ctx, pad.url);
    }
    for (const meta of Object.values(CalloutMeta)) {
      void this.loadUrl(ctx, meta.url);
    }
  }

  /** Plays a bundled SFX pad immediately if cached, or fetches and triggers as soon as ready. */
  playSfx(
    ctx: AudioContext,
    destination: AudioNode,
    padId: SfxPadId,
    gainLevel = 0.85
  ): void {
    const meta = SfxPadMeta[padId];
    if (!meta) return;

    const cached = this.cache.get(meta.url);
    if (cached) {
      this.startBuffer(ctx, destination, cached, gainLevel, false);
      return;
    }

    const requestedAt = Date.now();
    void this.loadUrl(ctx, meta.url).then((decoded) => {
      // Avoid surprising delayed sound if network stalled > 2.5 s
      if (!decoded || Date.now() - requestedAt > 2500) return;
      this.startBuffer(ctx, destination, decoded, gainLevel, false);
    });
  }

  /** Plays a bundled AU TTS callout, stopping any previous callout so voices never overlap. */
  playCallout(
    ctx: AudioContext,
    destination: AudioNode,
    calloutId: CalloutId,
    gainLevel = 0.92
  ): void {
    const meta = CalloutMeta[calloutId];
    if (!meta) return;

    const cached = this.cache.get(meta.url);
    if (cached) {
      this.startBuffer(ctx, destination, cached, gainLevel, true);
      return;
    }

    const requestedAt = Date.now();
    void this.loadUrl(ctx, meta.url).then((decoded) => {
      if (!decoded || Date.now() - requestedAt > 3000) return;
      this.startBuffer(ctx, destination, decoded, gainLevel, true);
    });
  }

  stopCallout(): void {
    if (this.activeCalloutSource) {
      try {
        this.activeCalloutSource.stop();
      } catch {
        // Already stopped
      }
      this.activeCalloutSource = null;
    }
  }

  private startBuffer(
    ctx: AudioContext,
    destination: AudioNode,
    buffer: AudioBuffer,
    gainLevel: number,
    isCallout: boolean
  ): void {
    if (ctx.state === 'closed') return;
    if (isCallout) {
      this.stopCallout();
    }

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = gainLevel;
      source.connect(gain);
      gain.connect(destination);
      source.start(ctx.currentTime);

      if (isCallout) {
        this.activeCalloutSource = source;
        source.onended = () => {
          if (this.activeCalloutSource === source) {
            this.activeCalloutSource = null;
          }
        };
      }
    } catch {
      // Ignore playback errors in restricted/mock audio environments
    }
  }

  private async loadUrl(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const cached = this.cache.get(url);
    if (cached) return cached;

    const existing = this.inflight.get(url);
    if (existing) return existing;

    if (typeof fetch !== 'function') {
      return null;
    }

    const promise = (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const arrayBuffer = await response.arrayBuffer();
        const decoded = await decodeWavOrAudio(ctx, arrayBuffer);
        this.cache.set(url, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.inflight.delete(url);
      }
    })();

    this.inflight.set(url, promise);
    return promise;
  }

  dispose(): void {
    this.stopCallout();
    this.cache.clear();
    this.inflight.clear();
    this.preloaded = false;
    this.preloadedVibes.clear();
  }
}
