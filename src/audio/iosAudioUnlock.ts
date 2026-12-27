import { encodeWavBuffer } from './SampleProcessor';

export type PreferredAudioSessionMode = 'playback' | 'play-and-record';

interface BrowserAudioSession {
  type:
    | 'auto'
    | 'playback'
    | 'transient'
    | 'transient-solo'
    | 'ambient'
    | 'play-and-record';
}

type NavigatorWithAudioSession = Navigator & {
  audioSession?: BrowserAudioSession;
};

let cachedSilentWavDataUri: string | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triplet >> 18) & 63];
    out += alphabet[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(triplet >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? alphabet[triplet & 63] : '=';
  }
  return out;
}

/**
 * Generates and caches a tiny valid 80 ms mono 16-bit PCM silent RIFF WAV data URI
 * (zero network requests, offline-safe). Used to nudge iOS/WKWebView onto the
 * media playback route so audio plays even when the hardware Silent Mode switch is on.
 */
export function getSilentWavDataUri(): string {
  if (cachedSilentWavDataUri) return cachedSilentWavDataUri;

  const sampleRate = 8000;
  const silentSamples = new Float32Array(640); // 80 ms of exact digital zeros
  const wavBuffer = encodeWavBuffer([silentSamples], sampleRate);
  const bytes = new Uint8Array(wavBuffer);

  cachedSilentWavDataUri = `data:audio/wav;base64,${bytesToBase64(bytes)}`;
  return cachedSilentWavDataUri;
}

/**
 * Detects iPhone / iPad / iPod browsers (including iPadOS Safari reporting a Macintosh UA).
 */
export function isIOSLikeDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  const platform = navigator.platform || '';
  const touchPoints =
    typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  return platform === 'MacIntel' && touchPoints > 1;
}

function isJsdomEnvironment(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /jsdom/i.test(navigator.userAgent || '');
}

/**
 * Returns true if the browser exposes the WebKit/W3C `navigator.audioSession` API
 * (Safari 16.4+ on iOS/iPadOS/macOS).
 */
export function hasNavigatorAudioSession(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithAudioSession;
  return Boolean(nav.audioSession && typeof nav.audioSession === 'object');
}

/**
 * Configures `navigator.audioSession.type` to `'playback'` (so Web Audio plays audibly
 * through iPhone/iPad speakers even when Silent Mode is on) or `'play-and-record'`
 * while microphone recording is active.
 */
export function setPreferredAudioSession(
  mode: PreferredAudioSessionMode
): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithAudioSession;
  if (!nav.audioSession || typeof nav.audioSession !== 'object') {
    return false;
  }
  try {
    if (nav.audioSession.type !== mode) {
      nav.audioSession.type = mode;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a 1-sample silent Web Audio buffer synchronously inside a user gesture to
 * reliably wake iOS/WebKit's hardware audio render thread on the very first tap.
 */
export function kickWebAudioContextSync(ctx: AudioContext): void {
  try {
    if (
      typeof ctx.createBuffer !== 'function' ||
      typeof ctx.createBufferSource !== 'function'
    ) {
      return;
    }
    const sampleRate =
      typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0
        ? ctx.sampleRate
        : 44100;
    const silent = ctx.createBuffer(1, 1, sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = silent;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore in minimal/mock AudioContext environments
  }
}

/**
 * Keeps iPhone & iPad browsers on the audible Playback audio route (bypassing
 * the hardware Silent switch) across both iOS Safari (`navigator.audioSession`)
 * and iOS WKWebView browsers like Chrome/Firefox/Messages (silent `<audio playsInline>`).
 */
export class IosAudioRouteUnlocker {
  private audioEl: HTMLAudioElement | null = null;
  private primed = false;
  private visibilityBound = false;

  private readonly handleVisibilityOrHide = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      this.pauseHtmlAudio();
      this.primed = false;
    }
  };

  private readonly handlePageHide = () => {
    this.pauseHtmlAudio();
    this.primed = false;
  };

  get isPrimed(): boolean {
    return this.primed;
  }

  setSessionMode(mode: PreferredAudioSessionMode): boolean {
    return setPreferredAudioSession(mode);
  }

  resetForForeground(): void {
    this.primed = false;
  }

  /**
   * Call synchronously inside a user gesture (`touchstart`/`touchend`/`pointerdown`/`click`).
   */
  unlockOnGesture(mode: PreferredAudioSessionMode = 'playback'): void {
    const hasAudioSession = setPreferredAudioSession(mode);

    // On Safari 16.4+ (`navigator.audioSession`), a one-shot 80 ms silent clip on first gesture
    // ensures CoreAudio commits the `playback` route immediately without keeping a Lock Screen widget.
    // On iOS WKWebView browsers without `navigator.audioSession` (Chrome/Firefox/Messages on iPhone),
    // loop the silent clip while foregrounded so iOS stays off the muted `ambient` category.
    const isIos = isIOSLikeDevice();
    if (!hasAudioSession && !isIos) {
      this.primed = true;
      return;
    }

    if (typeof Audio === 'undefined' || isJsdomEnvironment()) {
      this.primed = true;
      return;
    }

    const shouldLoop = !hasAudioSession && isIos;
    if (this.primed && (!shouldLoop || (this.audioEl && !this.audioEl.paused))) {
      return;
    }

    try {
      if (!this.audioEl) {
        const el = new Audio();
        el.src = getSilentWavDataUri();
        el.preload = 'auto';
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        el.setAttribute('x-webkit-airplay', 'deny');
        // Must NOT be muted: muted <audio> does not leave iOS's muted `ambient` category.
        // The PCM samples are exact digital zeros, so volume=1 is completely silent.
        el.muted = false;
        el.volume = 1;
        el.loop = shouldLoop;
        this.audioEl = el;
        this.bindVisibilityListeners();
      } else {
        this.audioEl.loop = shouldLoop;
      }

      const playResult = this.audioEl.play();
      if (playResult && typeof playResult.then === 'function') {
        void playResult
          .then(() => {
            this.primed = true;
          })
          .catch(() => {
            // Browser rejected outside a trusted gesture; keep primed=false so next tap retries
            this.primed = false;
          });
      } else {
        this.primed = true;
      }
    } catch {
      this.primed = false;
    }
  }

  private pauseHtmlAudio(): void {
    if (!this.audioEl) return;
    try {
      this.audioEl.pause();
    } catch {
      // Ignore pause errors
    }
  }

  private bindVisibilityListeners(): void {
    if (this.visibilityBound) return;
    this.visibilityBound = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityOrHide);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
  }

  dispose(): void {
    this.pauseHtmlAudio();
    if (this.audioEl) {
      try {
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {
        // Ignore cleanup errors
      }
      this.audioEl = null;
    }
    if (this.visibilityBound) {
      this.visibilityBound = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          this.handleVisibilityOrHide
        );
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', this.handlePageHide);
      }
    }
    this.primed = false;
  }
}
