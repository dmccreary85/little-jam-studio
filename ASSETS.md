# Asset Provenance & Licensing

Little Jam Studio is fully self-contained and makes zero third-party network requests at runtime. Every visual, audio, typographic, and musical asset bundled in this repository is documented below.

| Asset Category | Location | Provenance | License |
| --- | --- | --- | --- |
| **Bandmate Sprites & Stage Curtain** | `public/assets/sprites/*.webp` (`dino-drummer`, `bass-bear`, `synth-unicorn`, `silly-parrot`, `stage-curtain-frame`) | Custom AI-generated artwork created specifically for Little Jam Studio and optimised to transparent WebP. | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Non-Commercial) |
| **App & PWA Icons** | `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png` | Custom AI-generated icon artwork created for Little Jam Studio, exported at `192×192` and `512×512` with metadata stripped. | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Non-Commercial) |
| **Sound Effects (12 Pads)** | `public/assets/sfx/*.mp3` (6 Showtime gag pads + 6 Cozy Craft foley pads) | Custom AI-generated / synthesised sound effects created for Little Jam Studio and encoded to MP3. | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Non-Commercial) |
| **Voice Callouts (7 Clips)** | `public/assets/callouts/*.mp3` (`count-in`, `awesome-riff`, `mega-groove`, `encore-2min`, `cozy-2min`, `curtain-call`, `your-turn-talk`) | Custom Australian-English voice callouts generated specifically for Little Jam Studio. | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Non-Commercial) |
| **UI Typography (Fredoka & Nunito)** | `@fontsource/fredoka` and `@fontsource/nunito` (bundled locally by Vite) | Open-source font families by Milena Brandao (Fredoka) and Vernon Adams / Cyreal / Jacques Le Bailly (Nunito), packaged via Fontsource for self-hosted offline use with zero requests to Google Fonts. | SIL Open Font License 1.1 (OFL-1.1) |
| **UI Icons** | `lucide-react` | Open-source icon library. | ISC License |
| **Built-In Practice Songs (24 Songs)** | `src/core/practiceSongs.ts` | 16 Core melodies (*Twinkle Twinkle Little Star*, *Hot Cross Buns*, *Mary Had a Little Lamb*, *Frère Jacques*, *London Bridge*, *Wheels on the Bus*, *Baa, Baa, Black Sheep*, *Ode to Joy* by Beethoven 1824, *Old MacDonald Had a Farm*, *Row, Row, Row Your Boat*, *Itsy Bitsy Spider*, *If You're Happy & You Know It*, *Yankee Doodle*, *Happy Birthday to You*, *Jingle Bells* by Pierpont 1857, and *When the Saints Go Marching In*) plus 8 Pro Classics (*Für Elise* by Beethoven 1810, *In the Hall of the Mountain King* by Grieg 1875, *Greensleeves* traditional c. 1580, *Infernal Galop / Can-Can* by Offenbach 1858, *The Entertainer* by Scott Joplin 1902, *Rondo Alla Turca / Turkish March* by Mozart 1783, *Minuet in G* by Christian Petzold c. 1725, and *Canon in D* by Johann Pachelbel c. 1680). | Public Domain |

## Audio Synthesis & User Recordings

- All live drums, basslines, melodic synths, pitched custom samples, and Parrot voice effects are synthesised client-side via the browser's Web Audio API (`src/audio/`).
- User recordings (Silly Parrot clips, "My Sound" custom samples, and saved songs) remain 100% local in the browser's IndexedDB (or in-memory fallback in private browsing) and are never uploaded to any server.
