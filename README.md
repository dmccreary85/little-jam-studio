# Little Jam Studio

A kid-friendly, browser-based music studio, rainbow keyboard, and piano practice playground built for iPads, phones, and laptops.

**Live Demo:** [little-jam-studio.web.app](https://little-jam-studio.web.app)

| Band Studio (Showtime Stage) | Cozy Craft & Silly Parrot |
| :---: | :---: |
| ![Band Studio in Showtime Stage mode](docs/screenshots/studio-showtime.webp) | ![Cozy Craft vibe and Silly Parrot Voice Booth](docs/screenshots/studio-cozy-parrot.webp) |
| **Pro Jam Mini-DAW & 16-Step Beat Lab (Ages 7–10)** | **Pro Practice (24 Songs & Treble Clef Staff)** |
| ![Pro Jam Mini-DAW 4-track mixer, Section A/B, and 16-step Beat Lab](docs/screenshots/pro-jam-daw.webp) | ![Pro Practice Song Coach with live SVG Treble Clef sheet music and 24 built-in songs](docs/screenshots/pro-jam-practice.webp) |
| **Free Play 6-Layer Looper** | **Practice Hub (Little Jam Song Coach & Custom Song Maker)** |
| ![Free Play rainbow keyboard and 4-bar looper](docs/screenshots/freeplay.webp) | ![Practice Song Coach with falling rainbow notes, difficulty filters, and Add Song](docs/screenshots/practice-songcoach.webp) |

## Key Features

- **Little Jam (Ages 4–6) & Pro Jam (Ages 7–10) Mode Toggle:** Flip anytime in the top bar between **Little** (the clean animated band stage and 8-step drum grid) and **Pro** (a mini-DAW studio built for older kids). Pro Jam unlocks a stacked 4-track visual timeline with per-track volume faders, **Solo** and **Mute**, a live audio Spectrum/Oscilloscope visualizer, **Section A & B (Verse / Chorus)** songwriting with **A → B** chaining, a 16-step drum sequencer with Groove Swing and 4 pro beat presets, a 2-octave keyboard with 6 scale guides and optional **Scale Lock**, a live **Filter / Space Echo / Room Reverb** master FX strip, 6 diatonic chords, Record Quantize (`Off / 1/8 / 1/16`), a metronome click, and drag-to-resize notes in the Piano Roll.
- **Band Studio:** Build 4-bar songs with four animated bandmates onstage. Tap **Dino Drummer** for four chunky drum pads and an 8-step (or 16-step Pro) sequencer (with a one-tap Surprise Beat button), **Bass Bear** for bass grooves and keyboard lines, **Synth Unicorn** for melody voices and one-tap Magic Chords, and **Silly Parrot** for funny voice layers. Switch bandmates with a tap, mute or unmute parts live, tweak parts in the 4-bar Track Editor, trigger live sound-effect pads, and rely on silent autosave plus a 10-second **Bring it back** recovery toast if a song is cleared or replaced.
- **My Sound Sampler & Waveform Trimmer:** Record any laugh, clap, pet sound, or silly voice directly from the microphone, then play it pitch-shifted across the rainbow keyboard. Includes a Loop toggle, a non-destructive waveform trimmer with pitch preview keys, and a local Saved Sounds bank.
- **6-Clip Silly Parrot:** Layer up to six voice clips across a 4-bar song using either quick **Say Something!** recording or beat-synced **Sing Along** recording. Apply four voice effects (**Normal**, **Squeaky**, **Robot**, and **Dino**), place clips on an 8-slot bar timeline, or repeat a clip on every bar.
- **Free Play 6-Layer Looper:** Play a one-octave or two-octave rainbow keyboard with six instruments (Keytar, Piano, Space, Kalimba, Bass, and My Sound). Open the **Modes & FX** drawer for Auto-Chord, Rainbow Arp, octave shifts, Sustain, Bounce Echo, a built-in Groove Companion beat, and optional microphone piano listening. Stack up to six loop layers on the 4-bar piano roll and send them straight into Band Studio with each layer's original voice intact.
- **Practice Hub:** Four friendly learning modes designed for young players:
  - **Song Coach (16 Core Songs + 8 Pro Classics + Custom Song Maker):** Sixteen public-domain starter-to-superstar songs (*Twinkle Twinkle Little Star*, *Hot Cross Buns*, *Mary Had a Little Lamb*, *Frère Jacques*, *London Bridge*, *Wheels on the Bus*, *Baa, Baa, Black Sheep*, *Ode to Joy*, *Old MacDonald*, *Row, Row, Row Your Boat*, *Itsy Bitsy Spider*, *If You're Happy & You Know It*, *Yankee Doodle*, *Happy Birthday*, *Jingle Bells*, and *When the Saints Go Marching In*), plus **8 Pro Classics** unlocked in Pro Jam mode (*Für Elise*, *Hall of the Mountain King*, *Greensleeves*, *Can-Can*, *The Entertainer*, *Turkish March*, *Minuet in G*, and *Pachelbel's Canon*) with an optional live SVG **Treble Clef** sheet-music reading strip, encouraging **Perfect / Good / Early / Late** timing feedback, combo streak, 1–3 Gold Stars, and a practice metronome click. Supports colour-matched falling notes, lyrics, optional finger numbers (1 to 5), **Wait for Me** or **Keep Going** pacing, difficulty filter pills, and adjustable speed (`0.6x` to `1.2x`).
  - **Unlimited Custom Songs, AI Prompt & MIDI/JSON Importer:** Tap **Add Song** inside Song Coach to create your own practice songs in three ways: **Tap Keys** directly on the rainbow keyboard with live note pills and lyrics, type or paste **Quick Notes** (`C D E C | E F G2`) with one-tap examples, or open **AI & Import** to copy a ready-made prompt for Gemini, ChatGPT, or Claude (and paste the JSON reply straight back in) or load Standard MIDI (`.mid`/`.midi`) and exported Little Jam Studio `.json` files. Custom songs save locally in IndexedDB with edit, export, and undoable delete controls.
  - **Copy the Parrot:** A call-and-response ear game across Starter, Groovy, and Superstar levels with zero harsh error buzzers.
  - **Keyboard Explorer:** Four hands-on lessons covering black-key landmarks, high and low pitch, rhythm, and chords.
  - **Producer Lab:** Six guided studio missions that launch straight into Band Studio.
  - **Listen to My Piano (Optional Mic):** Play a real acoustic or toy keyboard near the device microphone to light up on-screen keys and trigger notes in Practice and Free Play.
- **Showtime & Cozy Craft Vibes:** Switch anytime between **Showtime** (theatre curtains, glowing stage lights, and comedy gag SFX) and **Cozy Craft** (warm wooden stage, paper lanterns, and gentle nature foley SFX).
- **No Dark Patterns:** Everything is unlocked from the first tap. There are no accounts, no paywalls, no ads, no streak guilt, no countdown locks, and no harsh failure sounds.

## Privacy & Parent Safety Guarantee

Little Jam Studio is built so parents can hand over an iPad or phone without worrying about data collection:

- **100% browser-local audio and storage:** All instruments, drum synthesis, voice effects, MIDI parsing, and pitch detection run locally in the browser using the Web Audio API. Songs, working drafts, custom practice songs, custom samples, and Parrot voice clips stay in the device's local IndexedDB (falling back safely to temporary session memory if private browsing blocks storage).
- **Zero accounts, zero analytics, zero tracking:** No sign-ups, no cookies for tracking, no telemetry beacons, and no crash reporters.
- **Zero external network requests:** All sprites, sound effects, callouts, and UI fonts (`@fontsource/fredoka` and `@fontsource/nunito`) are self-hosted inside the app bundle. Once loaded, the app makes zero requests to third-party domains.
- **Microphone recordings never leave the device:** Audio captured for Silly Parrot, My Sound, or Listen to My Piano is processed locally in memory and local IndexedDB only. Audio only leaves the browser if you explicitly choose **Save** and download or share an offline `.wav` mixdown.

## Quick Start

Requires Node.js 20.19+ or 22+.

```bash
npm ci
npm run dev
```

Other helpful commands:

```bash
npm test          # Run the Vitest unit and UI test suite
npm run typecheck # Run TypeScript type checking
npm run build     # Build the production static bundle into dist/
npm run preview   # Preview the built dist/ bundle locally
```

## Self-Hosting

Because Little Jam Studio builds to a plain static site in `dist/`, you can host it anywhere that serves static files over HTTPS:

- **Firebase Hosting:** `firebase.json` is already configured to serve `dist/` with SPA rewrites and immutable asset caching. Run `npm run build` followed by `firebase deploy`.
- **Cloudflare Pages:** Connect the repository, set the build command to `npm run build`, and set the output directory to `dist`.
- **GitHub Pages:** Build `dist/` with the matching `base` path in `vite.config.ts` (if serving from a subpath) and publish the `dist/` folder via GitHub Actions.

> **HTTPS requirement:** Modern browsers only allow microphone access (`navigator.mediaDevices.getUserMedia`) on `https://` origins or `http://localhost`. Serve over HTTPS if you want Silly Parrot, My Sound, and Listen to My Piano to work on phones and tablets.

## iPad & iPhone Tips

- **Add to Home Screen:** Open the app in Safari, tap **Share**, and choose **Add to Home Screen** for a full-screen, distraction-free studio.
- **Audio on iPhone & iPad:** Little Jam Studio configures Safari's `playback` audio session automatically so sound plays even when Silent Mode is switched on. If you still do not hear sound, turn media volume up, check Bluetooth speakers, and tap the yellow **`?`** button in the top bar to run the built-in **Test Sound** chime.

## Architecture & License

```text
little-jam-studio/
├── public/assets/           # Optimised WebP sprites, MP3 SFX, voice callouts, PWA icons
├── src/
│   ├── core/                # Data models, 24 built-in songs, MIDI/text/JSON song importer, missions, IndexedDB storage
│   ├── audio/               # Web Audio synth, mic capture, pitch detection, Parrot FX, WAV bouncer
│   ├── state/               # Studio React context, silent autosave, undo & Bring-it-back recovery
│   ├── components/
│   │   ├── decks/           # DrumDeck, BassDeck, SynthDeck, ParrotDeck, PianoKeyboard
│   │   ├── freeplay/        # FreePlayView, FreePlayKeyboard, 6-layer FreePlayLooper
│   │   ├── practice/        # PracticeHubView, SongCoachView, SongCreatorModal, CopyParrotView, Explorer, ProducerLab
│   │   └── modals/          # TrackEditor, SampleEditor, SaveExport, SongsLibrary, QuickHelp
│   └── styles/              # Studio layout, responsive mobile/tablet styles, reduced-motion rules
├── docs/screenshots/        # README showcase WebP screenshots
├── ASSETS.md                # Full asset provenance and licensing table
└── LICENSE                  # PolyForm Noncommercial License 1.0.0
```

- **Repository:** [github.com/dmccreary85/little-jam-studio](https://github.com/dmccreary85/little-jam-studio)
- **Assets & Provenance:** See [`ASSETS.md`](ASSETS.md) for the full breakdown of artwork, audio (CC BY-NC-SA 4.0), self-hosted fonts (SIL OFL 1.1), and public-domain songs.
- **License:** Source code is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE) (free for personal, family, hobby, educational, and non-profit use; commercial use is not permitted). Custom artwork and audio assets are licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- **Contributing:** Pull requests and bug reports are welcome. Please keep all audio and UI assets self-hosted with clear licensing, and never commit personal photos, children's voice recordings, or identifying details to the repository.
