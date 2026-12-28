import type {
  MagicChordTarget,
  PracticeLesson,
  PracticeLessonId,
  PracticeSong,
  PracticeSongNote,
  SongDifficulty,
} from './types';

// MARK: - Song Difficulty Metadata

export const SongDifficultyMeta: Record<
  SongDifficulty,
  { id: SongDifficulty; label: string; starsText: string }
> = {
  starter: { id: 'starter', label: 'Starter', starsText: '★' },
  groovy: { id: 'groovy', label: 'Groovy', starsText: '★★' },
  superstar: { id: 'superstar', label: 'Superstar', starsText: '★★★' },
};

// MARK: - MIDI Constants (C4–C5)

const C4 = 60;
const Cs4 = 61;
const Db4 = 61;
const D4 = 62;
const Eb4 = 63;
const E4 = 64;
const F4 = 65;
const Fs4 = 66;
const G4 = 67;
const Gs4 = 68;
const Ab4 = 68;
const A4 = 69;
const Bb4 = 70;
const B4 = 71;
const C5 = 72;

type NoteSpec = readonly [
  midiNote: number,
  durationBeats: number,
  lyric: string,
  finger: number,
];

function buildNotes(specs: readonly NoteSpec[]): {
  notes: PracticeSongNote[];
  totalBeats: number;
} {
  let beat = 0;
  const notes: PracticeSongNote[] = specs.map((spec, index) => {
    const durationBeats = Math.max(0.25, spec[1]);
    const note: PracticeSongNote = {
      id: index,
      midiNote: spec[0],
      startBeat: beat,
      durationBeats,
      lyric: spec[2],
      finger: Math.min(Math.max(spec[3], 1), 5),
    };
    beat += durationBeats;
    return note;
  });
  const last = notes[notes.length - 1];
  const totalBeats = last ? last.startBeat + last.durationBeats + 1.0 : 1.0;
  return { notes, totalBeats };
}

function makeSong(
  meta: Omit<PracticeSong, 'notes' | 'totalBeats'>,
  specs: readonly NoteSpec[]
): PracticeSong {
  const { notes, totalBeats } = buildNotes(specs);
  return { ...meta, notes, totalBeats };
}

// MARK: - Built-in 16 Kid-Favourite Melodies (C4–C5)

export const twinkleTwinkle: PracticeSong = makeSong(
  {
    id: 'twinkle-twinkle',
    title: 'Twinkle Twinkle Little Star',
    subtitle: 'Sparkly starry melody',
    emoji: '⭐',
    difficulty: 'starter',
    baseBpm: 92,
    bandMate: 'synthUnicorn',
  },
  [
    [C4, 1.0, 'Twin-', 1],
    [C4, 1.0, 'kle', 1],
    [G4, 1.0, 'twin-', 5],
    [G4, 1.0, 'kle', 5],
    [A4, 1.0, 'lit-', 5],
    [A4, 1.0, 'tle', 5],
    [G4, 2.0, 'star!', 4],
    [F4, 1.0, 'How', 4],
    [F4, 1.0, 'I', 4],
    [E4, 1.0, 'won-', 3],
    [E4, 1.0, 'der', 3],
    [D4, 1.0, 'what', 2],
    [D4, 1.0, 'you', 2],
    [C4, 2.0, 'are!', 1],
  ]
);

export const hotCrossBuns: PracticeSong = makeSong(
  {
    id: 'hot-cross-buns',
    title: 'Hot Cross Buns',
    subtitle: 'Just 3 keys: E, D, C!',
    emoji: '🥐',
    difficulty: 'starter',
    baseBpm: 88,
    bandMate: 'bassBear',
  },
  [
    [E4, 1.0, 'Hot', 3],
    [D4, 1.0, 'cross', 2],
    [C4, 2.0, 'buns!', 1],
    [E4, 1.0, 'Hot', 3],
    [D4, 1.0, 'cross', 2],
    [C4, 2.0, 'buns!', 1],
    [C4, 0.5, 'One', 1],
    [C4, 0.5, 'a', 1],
    [C4, 0.5, 'pen-', 1],
    [C4, 0.5, 'ny', 1],
    [D4, 0.5, 'two', 2],
    [D4, 0.5, 'a', 2],
    [D4, 0.5, 'pen-', 2],
    [D4, 0.5, 'ny', 2],
    [E4, 1.0, 'Hot', 3],
    [D4, 1.0, 'cross', 2],
    [C4, 2.0, 'buns!', 1],
  ]
);

export const maryHadALittleLamb: PracticeSong = makeSong(
  {
    id: 'mary-had-a-little-lamb',
    title: 'Mary Had a Little Lamb',
    subtitle: 'Bouncy C-D-E-G groove',
    emoji: '🐑',
    difficulty: 'starter',
    baseBpm: 96,
    bandMate: 'sillyParrot',
  },
  [
    [E4, 1.0, 'Ma-', 3],
    [D4, 1.0, 'ry', 2],
    [C4, 1.0, 'had', 1],
    [D4, 1.0, 'a', 2],
    [E4, 1.0, 'lit-', 3],
    [E4, 1.0, 'tle', 3],
    [E4, 2.0, 'lamb,', 3],
    [D4, 1.0, 'lit-', 2],
    [D4, 1.0, 'tle', 2],
    [D4, 2.0, 'lamb,', 2],
    [E4, 1.0, 'lit-', 3],
    [G4, 1.0, 'tle', 5],
    [G4, 2.0, 'lamb!', 5],
    [E4, 1.0, 'Ma-', 3],
    [D4, 1.0, 'ry', 2],
    [C4, 1.0, 'had', 1],
    [D4, 1.0, 'a', 2],
    [E4, 1.0, 'lit-', 3],
    [E4, 1.0, 'tle', 3],
    [E4, 1.0, 'lamb,', 3],
    [E4, 1.0, 'whose', 3],
    [D4, 1.0, 'fleece', 2],
    [D4, 1.0, 'was', 2],
    [E4, 1.0, 'white', 3],
    [D4, 1.0, 'as', 2],
    [C4, 2.0, 'snow!', 1],
  ]
);

export const odeToJoy: PracticeSong = makeSong(
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    subtitle: '5-finger Beethoven anthem',
    emoji: '🎉',
    difficulty: 'groovy',
    baseBpm: 100,
    bandMate: 'dinoDrummer',
  },
  [
    [E4, 1.0, 'Joy-', 3],
    [E4, 1.0, 'ful,', 3],
    [F4, 1.0, 'joy-', 4],
    [G4, 1.0, 'ful', 5],
    [G4, 1.0, 'we', 5],
    [F4, 1.0, 'play', 4],
    [E4, 1.0, 'to-', 3],
    [D4, 1.0, 'day,', 2],
    [C4, 1.0, 'all', 1],
    [C4, 1.0, 'the', 1],
    [D4, 1.0, 'band-', 2],
    [E4, 1.0, 'mates', 3],
    [E4, 1.5, 'shout', 3],
    [D4, 0.5, 'hoo-', 2],
    [D4, 2.0, 'ray!', 2],
    [E4, 1.0, 'Sing', 3],
    [E4, 1.0, 'and', 3],
    [F4, 1.0, 'dance', 4],
    [G4, 1.0, 'up', 5],
    [G4, 1.0, 'on', 5],
    [F4, 1.0, 'the', 4],
    [E4, 1.0, 'stage', 3],
    [D4, 1.0, 'now,', 2],
    [C4, 1.0, 'clap', 1],
    [C4, 1.0, 'your', 1],
    [D4, 1.0, 'hands', 2],
    [E4, 1.0, 'and', 3],
    [D4, 1.5, 'rock', 2],
    [C4, 0.5, 'a-', 1],
    [C4, 2.0, 'way!', 1],
  ]
);

export const oldMacDonald: PracticeSong = makeSong(
  {
    id: 'old-macdonald',
    title: 'Old MacDonald',
    subtitle: 'E-I-E-I-O farm jam!',
    emoji: '🐮',
    difficulty: 'groovy',
    baseBpm: 98,
    bandMate: 'bassBear',
  },
  [
    [G4, 1.0, 'Old', 3],
    [G4, 1.0, 'Mac-', 3],
    [G4, 1.0, 'Don-', 3],
    [D4, 1.0, 'ald', 1],
    [E4, 1.0, 'had', 2],
    [E4, 1.0, 'a', 2],
    [D4, 2.0, 'farm,', 1],
    [B4, 1.0, 'E-', 5],
    [B4, 1.0, 'I-', 5],
    [A4, 1.0, 'E-', 4],
    [A4, 1.0, 'I-', 4],
    [G4, 2.0, 'O!', 3],
    [D4, 1.0, 'And', 1],
    [G4, 1.0, 'on', 3],
    [G4, 1.0, 'that', 3],
    [G4, 1.0, 'farm', 3],
    [D4, 1.0, 'he', 1],
    [E4, 1.0, 'had', 2],
    [E4, 1.0, 'a', 2],
    [D4, 2.0, 'band,', 1],
    [B4, 1.0, 'E-', 5],
    [B4, 1.0, 'I-', 5],
    [A4, 1.0, 'E-', 4],
    [A4, 1.0, 'I-', 4],
    [G4, 2.0, 'O!', 3],
  ]
);

export const rowYourBoat: PracticeSong = makeSong(
  {
    id: 'row-your-boat',
    title: 'Row Your Boat',
    subtitle: 'Sail all the way up to high C!',
    emoji: '🚣',
    difficulty: 'groovy',
    baseBpm: 100,
    bandMate: 'sillyParrot',
  },
  [
    [C4, 1.5, 'Row,', 1],
    [C4, 1.5, 'row,', 1],
    [C4, 1.0, 'row', 1],
    [D4, 0.5, 'your', 2],
    [E4, 1.5, 'boat,', 3],
    [E4, 1.0, 'gent-', 3],
    [D4, 0.5, 'ly', 2],
    [E4, 1.0, 'down', 3],
    [F4, 0.5, 'the', 4],
    [G4, 2.0, 'stream!', 5],
    [C5, 0.5, 'Mer-', 5],
    [C5, 0.5, 'ri-', 5],
    [C5, 0.5, 'ly,', 5],
    [G4, 0.5, 'mer-', 3],
    [G4, 0.5, 'ri-', 3],
    [G4, 0.5, 'ly,', 3],
    [E4, 0.5, 'mer-', 2],
    [E4, 0.5, 'ri-', 2],
    [E4, 0.5, 'ly,', 2],
    [C4, 0.5, 'mer-', 1],
    [C4, 0.5, 'ri-', 1],
    [C4, 0.5, 'ly,', 1],
    [G4, 1.0, 'life', 5],
    [F4, 0.5, 'is', 4],
    [E4, 1.0, 'but', 3],
    [D4, 0.5, 'a', 2],
    [C4, 2.0, 'dream!', 1],
  ]
);

export const happyBirthday: PracticeSong = makeSong(
  {
    id: 'happy-birthday',
    title: 'Happy Birthday',
    subtitle: 'Party classic with a magic black key!',
    emoji: '🎂',
    difficulty: 'superstar',
    baseBpm: 94,
    bandMate: 'synthUnicorn',
  },
  [
    [C4, 0.75, 'Hap-', 1],
    [C4, 0.25, 'py', 1],
    [D4, 1.0, 'Birth-', 2],
    [C4, 1.0, 'day', 1],
    [F4, 1.0, 'to', 4],
    [E4, 2.0, 'you!', 3],
    [C4, 0.75, 'Hap-', 1],
    [C4, 0.25, 'py', 1],
    [D4, 1.0, 'Birth-', 2],
    [C4, 1.0, 'day', 1],
    [G4, 1.0, 'to', 5],
    [F4, 2.0, 'you!', 4],
    [C4, 0.75, 'Hap-', 1],
    [C4, 0.25, 'py', 1],
    [C5, 1.0, 'Birth-', 5],
    [A4, 1.0, 'day', 4],
    [F4, 1.0, 'dear', 2],
    [E4, 1.0, 'friend,', 2],
    [D4, 2.0, 'hey!', 1],
    [Bb4, 0.75, 'Hap-', 4],
    [Bb4, 0.25, 'py', 4],
    [A4, 1.0, 'Birth-', 3],
    [F4, 1.0, 'day', 2],
    [G4, 1.0, 'to', 3],
    [F4, 2.0, 'you!', 2],
  ]
);

export const jingleBells: PracticeSong = makeSong(
  {
    id: 'jingle-bells',
    title: 'Jingle Bells',
    subtitle: 'Speedy festive sleigh ride',
    emoji: '🔔',
    difficulty: 'superstar',
    baseBpm: 108,
    bandMate: 'dinoDrummer',
  },
  [
    [E4, 1.0, 'Jin-', 3],
    [E4, 1.0, 'gle', 3],
    [E4, 2.0, 'bells,', 3],
    [E4, 1.0, 'jin-', 3],
    [E4, 1.0, 'gle', 3],
    [E4, 2.0, 'bells,', 3],
    [E4, 1.0, 'jin-', 3],
    [G4, 1.0, 'gle', 5],
    [C4, 1.5, 'all', 1],
    [D4, 0.5, 'the', 2],
    [E4, 2.5, 'way!', 3],
    [F4, 1.0, 'Oh', 4],
    [F4, 1.0, 'what', 4],
    [F4, 1.5, 'fun', 4],
    [F4, 0.5, 'it', 4],
    [F4, 1.0, 'is', 4],
    [E4, 1.0, 'to', 3],
    [E4, 1.0, 'ride', 3],
    [E4, 1.0, 'in', 3],
    [G4, 1.0, 'one-', 5],
    [G4, 1.0, 'horse', 5],
    [F4, 1.0, 'o-', 4],
    [D4, 1.0, 'pen', 2],
    [C4, 2.5, 'sleigh!', 1],
  ]
);

export const frereJacques: PracticeSong = makeSong(
  {
    id: 'frere-jacques',
    title: 'Frère Jacques',
    subtitle: 'Classic round with easy repeat patterns',
    emoji: '🔔',
    difficulty: 'starter',
    baseBpm: 92,
    bandMate: 'bassBear',
  },
  [
    [C4, 1.0, 'Frè-', 1],
    [D4, 1.0, 're', 2],
    [E4, 1.0, 'Jac-', 3],
    [C4, 1.0, 'ques,', 1],
    [C4, 1.0, 'Frè-', 1],
    [D4, 1.0, 're', 2],
    [E4, 1.0, 'Jac-', 3],
    [C4, 1.0, 'ques,', 1],
    [E4, 1.0, 'Dor-', 3],
    [F4, 1.0, 'mez-', 4],
    [G4, 2.0, 'vous?', 5],
    [E4, 1.0, 'Dor-', 3],
    [F4, 1.0, 'mez-', 4],
    [G4, 2.0, 'vous?', 5],
    [G4, 0.5, 'Son-', 4],
    [A4, 0.5, 'nez', 5],
    [G4, 0.5, 'les', 4],
    [F4, 0.5, 'ma-', 3],
    [E4, 1.0, 'ti-', 2],
    [C4, 1.0, 'nes,', 1],
    [G4, 0.5, 'Son-', 4],
    [A4, 0.5, 'nez', 5],
    [G4, 0.5, 'les', 4],
    [F4, 0.5, 'ma-', 3],
    [E4, 1.0, 'ti-', 2],
    [C4, 1.0, 'nes,', 1],
    [C4, 1.0, 'Ding,', 1],
    [G4, 1.0, 'dang,', 5],
    [C4, 2.0, 'dong!', 1],
    [C4, 1.0, 'Ding,', 1],
    [G4, 1.0, 'dang,', 5],
    [C4, 2.0, 'dong!', 1],
  ]
);

export const londonBridge: PracticeSong = makeSong(
  {
    id: 'london-bridge',
    title: 'London Bridge',
    subtitle: 'Bouncy white-key classic',
    emoji: '🌉',
    difficulty: 'starter',
    baseBpm: 96,
    bandMate: 'dinoDrummer',
  },
  [
    [G4, 1.5, 'Lon-', 4],
    [A4, 0.5, 'don', 5],
    [G4, 1.0, 'Bridge', 4],
    [F4, 1.0, 'is', 3],
    [E4, 1.0, 'fall-', 2],
    [F4, 1.0, 'ing', 3],
    [G4, 2.0, 'down,', 4],
    [D4, 1.0, 'Fall-', 1],
    [E4, 1.0, 'ing', 2],
    [F4, 2.0, 'down,', 3],
    [E4, 1.0, 'Fall-', 2],
    [F4, 1.0, 'ing', 3],
    [G4, 2.0, 'down,', 4],
    [G4, 1.5, 'Lon-', 4],
    [A4, 0.5, 'don', 5],
    [G4, 1.0, 'Bridge', 4],
    [F4, 1.0, 'is', 3],
    [E4, 1.0, 'fall-', 2],
    [F4, 1.0, 'ing', 3],
    [G4, 2.0, 'down,', 4],
    [D4, 2.0, 'My', 2],
    [G4, 2.0, 'fair', 5],
    [E4, 1.0, 'la-', 3],
    [C4, 3.0, 'dy!', 1],
  ]
);

export const wheelsOnTheBus: PracticeSong = makeSong(
  {
    id: 'wheels-on-the-bus',
    title: 'Wheels on the Bus',
    subtitle: 'Round and round up to High C!',
    emoji: '🚌',
    difficulty: 'starter',
    baseBpm: 96,
    bandMate: 'sillyParrot',
  },
  [
    [C4, 1.0, 'The', 1],
    [F4, 1.0, 'wheels', 2],
    [F4, 0.5, 'on', 2],
    [F4, 0.5, 'the', 2],
    [F4, 1.0, 'bus', 2],
    [A4, 1.0, 'go', 4],
    [C5, 1.0, 'round', 5],
    [A4, 1.0, 'and', 4],
    [F4, 2.0, 'round,', 2],
    [G4, 1.0, 'Round', 3],
    [E4, 1.0, 'and', 2],
    [C4, 2.0, 'round,', 1],
    [C5, 1.0, 'Round', 5],
    [A4, 1.0, 'and', 4],
    [F4, 2.0, 'round,', 2],
    [C4, 1.0, 'The', 1],
    [F4, 1.0, 'wheels', 2],
    [F4, 0.5, 'on', 2],
    [F4, 0.5, 'the', 2],
    [F4, 1.0, 'bus', 2],
    [A4, 1.0, 'go', 4],
    [C5, 1.0, 'round', 5],
    [A4, 1.0, 'and', 4],
    [F4, 2.0, 'round,', 2],
    [G4, 1.0, 'All', 4],
    [C4, 1.0, 'through', 1],
    [C4, 1.0, 'the', 1],
    [F4, 2.0, 'town!', 3],
  ]
);

export const baaBaaBlackSheep: PracticeSong = makeSong(
  {
    id: 'baa-baa-black-sheep',
    title: 'Baa, Baa, Black Sheep',
    subtitle: 'Three bags full on bright white keys',
    emoji: '🐑',
    difficulty: 'starter',
    baseBpm: 90,
    bandMate: 'synthUnicorn',
  },
  [
    [C4, 1.0, 'Baa,', 1],
    [C4, 1.0, 'baa,', 1],
    [G4, 1.0, 'black', 4],
    [G4, 1.0, 'sheep,', 4],
    [A4, 0.5, 'Have', 5],
    [A4, 0.5, 'you', 5],
    [A4, 0.5, 'a-', 5],
    [A4, 0.5, 'ny', 5],
    [G4, 2.0, 'wool?', 4],
    [F4, 1.0, 'Yes', 4],
    [F4, 1.0, 'sir,', 4],
    [E4, 1.0, 'yes', 3],
    [E4, 1.0, 'sir,', 3],
    [D4, 1.0, 'Three', 2],
    [D4, 1.0, 'bags', 2],
    [C4, 2.0, 'full!', 1],
  ]
);

export const itsyBitsySpider: PracticeSong = makeSong(
  {
    id: 'itsy-bitsy-spider',
    title: 'Itsy Bitsy Spider',
    subtitle: 'Climb the water spout with B-flat!',
    emoji: '🕷️',
    difficulty: 'groovy',
    baseBpm: 94,
    bandMate: 'sillyParrot',
  },
  [
    [C4, 0.5, 'The', 1],
    [F4, 1.0, 'it-', 2],
    [F4, 0.5, 'sy', 2],
    [F4, 1.0, 'bit-', 2],
    [G4, 0.5, 'sy', 3],
    [A4, 1.5, 'spi-', 4],
    [A4, 1.0, 'der,', 4],
    [A4, 1.0, 'Climbed', 4],
    [G4, 0.5, 'up', 3],
    [F4, 1.0, 'the', 2],
    [G4, 0.5, 'wa-', 3],
    [A4, 1.0, 'ter', 4],
    [F4, 2.0, 'spout!', 2],
    [A4, 1.0, 'Down', 3],
    [A4, 0.5, 'came', 3],
    [Bb4, 1.0, 'the', 4],
    [C5, 1.5, 'rain', 5],
    [C5, 1.0, 'and', 5],
    [Bb4, 1.0, 'Washed', 4],
    [A4, 0.5, 'the', 3],
    [Bb4, 1.0, 'spi-', 4],
    [C5, 1.0, 'der', 5],
    [A4, 2.0, 'out!', 3],
    [F4, 1.0, 'Out', 2],
    [F4, 0.5, 'came', 2],
    [G4, 1.0, 'the', 3],
    [A4, 1.5, 'sun', 4],
    [A4, 1.0, 'and', 4],
    [G4, 1.0, 'Dried', 3],
    [F4, 0.5, 'up', 2],
    [G4, 1.0, 'all', 3],
    [A4, 1.0, 'the', 4],
    [F4, 2.0, 'rain,', 2],
    [C4, 0.5, 'So', 1],
    [C4, 0.5, 'the', 1],
    [F4, 1.0, 'it-', 2],
    [F4, 0.5, 'sy', 2],
    [F4, 1.0, 'bit-', 2],
    [G4, 0.5, 'sy', 3],
    [A4, 1.5, 'spi-', 4],
    [A4, 1.0, 'der,', 4],
    [A4, 1.0, 'Climbed', 4],
    [G4, 0.5, 'up', 3],
    [F4, 1.0, 'the', 2],
    [G4, 0.5, 'spout', 3],
    [A4, 1.0, 'a-', 4],
    [F4, 2.0, 'gain!', 2],
  ]
);

export const happyAndYouKnowIt: PracticeSong = makeSong(
  {
    id: 'happy-and-you-know-it',
    title: "If You're Happy & You Know It",
    subtitle: 'Clap-clap party tune in F major',
    emoji: '👏',
    difficulty: 'groovy',
    baseBpm: 104,
    bandMate: 'dinoDrummer',
  },
  [
    [C4, 0.5, 'If', 1],
    [C4, 0.5, "you're", 1],
    [F4, 0.5, 'hap-', 3],
    [F4, 0.5, 'py', 3],
    [F4, 0.5, 'and', 3],
    [F4, 0.5, 'you', 3],
    [F4, 0.5, 'know', 3],
    [F4, 0.5, 'it,', 3],
    [E4, 0.5, 'clap', 2],
    [F4, 0.5, 'your', 3],
    [G4, 2.0, 'hands!', 4],
    [C4, 0.5, 'If', 1],
    [C4, 0.5, "you're", 1],
    [G4, 0.5, 'hap-', 3],
    [G4, 0.5, 'py', 3],
    [G4, 0.5, 'and', 3],
    [G4, 0.5, 'you', 3],
    [G4, 0.5, 'know', 3],
    [G4, 0.5, 'it,', 3],
    [F4, 0.5, 'clap', 2],
    [G4, 0.5, 'your', 3],
    [A4, 2.0, 'hands!', 4],
    [A4, 0.5, 'If', 4],
    [A4, 0.5, "you're", 4],
    [Bb4, 0.5, 'hap-', 5],
    [Bb4, 0.5, 'py', 5],
    [Bb4, 0.5, 'and', 5],
    [Bb4, 0.5, 'you', 5],
    [Bb4, 0.5, 'know', 5],
    [A4, 0.5, 'it,', 4],
    [G4, 1.0, 'hey!', 3],
    [A4, 0.5, 'And', 4],
    [A4, 0.5, 'you', 4],
    [A4, 0.5, 'want', 4],
    [G4, 0.5, 'to', 3],
    [F4, 1.0, 'show,', 2],
    [G4, 0.5, 'then', 3],
    [G4, 0.5, 'just', 3],
    [G4, 0.5, 'clap,', 3],
    [F4, 0.5, 'clap', 2],
    [E4, 0.5, 'your', 1],
    [F4, 2.0, 'hands!', 2],
  ]
);

export const yankeeDoodle: PracticeSong = makeSong(
  {
    id: 'yankee-doodle',
    title: 'Yankee Doodle',
    subtitle: 'Peppy marching tune with B-flat',
    emoji: '🎺',
    difficulty: 'groovy',
    baseBpm: 108,
    bandMate: 'bassBear',
  },
  [
    [F4, 1.0, 'Yan-', 2],
    [F4, 1.0, 'kee', 2],
    [G4, 1.0, 'Doo-', 3],
    [A4, 1.0, 'dle', 4],
    [F4, 1.0, 'went', 2],
    [A4, 1.0, 'to', 4],
    [G4, 1.0, 'town', 3],
    [C4, 1.0, 'a-', 1],
    [F4, 1.0, 'ri-', 2],
    [F4, 1.0, 'ding', 2],
    [G4, 1.0, 'on', 3],
    [A4, 1.0, 'a', 4],
    [F4, 2.0, 'po-', 2],
    [E4, 2.0, 'ny,', 1],
    [F4, 1.0, 'Stuck', 2],
    [F4, 1.0, 'a', 2],
    [G4, 1.0, 'fea-', 3],
    [A4, 1.0, 'ther', 4],
    [Bb4, 1.0, 'in', 5],
    [A4, 1.0, 'his', 4],
    [G4, 1.0, 'cap', 3],
    [F4, 1.0, 'and', 2],
    [E4, 1.0, 'called', 3],
    [C4, 1.0, 'it', 1],
    [D4, 1.0, 'ma-', 2],
    [E4, 1.0, 'ca-', 3],
    [F4, 2.0, 'ro-', 4],
    [F4, 2.0, 'ni!', 4],
  ]
);

export const whenTheSaints: PracticeSong = makeSong(
  {
    id: 'when-the-saints',
    title: 'When the Saints Go Marching In',
    subtitle: 'Joyful jazz parade anthem!',
    emoji: '🎷',
    difficulty: 'superstar',
    baseBpm: 112,
    bandMate: 'synthUnicorn',
  },
  [
    [C4, 1.0, 'Oh', 1],
    [E4, 1.0, 'when', 3],
    [F4, 1.0, 'the', 4],
    [G4, 4.0, 'saints,', 5],
    [C4, 1.0, 'Go', 1],
    [E4, 1.0, 'march-', 3],
    [F4, 1.0, 'ing', 4],
    [G4, 4.0, 'in,', 5],
    [C4, 1.0, 'Oh', 1],
    [E4, 1.0, 'when', 3],
    [F4, 1.0, 'the', 4],
    [G4, 2.0, 'saints', 5],
    [E4, 2.0, 'go', 3],
    [C4, 2.0, 'march-', 1],
    [E4, 2.0, 'ing', 3],
    [D4, 4.0, 'in!', 2],
    [E4, 1.0, 'Oh', 3],
    [E4, 1.0, 'yes', 3],
    [D4, 1.0, 'I', 2],
    [C4, 1.5, 'want', 1],
    [C4, 1.5, 'to', 1],
    [E4, 1.0, 'be', 3],
    [G4, 2.0, 'in', 5],
    [G4, 1.0, 'that', 5],
    [F4, 3.0, 'band,', 4],
    [E4, 1.0, 'When', 3],
    [F4, 1.0, 'the', 4],
    [G4, 2.0, 'saints', 5],
    [E4, 2.0, 'go', 3],
    [C4, 2.0, 'march-', 1],
    [D4, 2.0, 'ing', 2],
    [C4, 4.0, 'in!', 1],
  ]
);

export const PRACTICE_SONGS: readonly PracticeSong[] = [
  // Starter (7)
  twinkleTwinkle,
  hotCrossBuns,
  maryHadALittleLamb,
  frereJacques,
  londonBridge,
  wheelsOnTheBus,
  baaBaaBlackSheep,
  // Groovy (6)
  odeToJoy,
  oldMacDonald,
  rowYourBoat,
  itsyBitsySpider,
  happyAndYouKnowIt,
  yankeeDoodle,
  // Superstar (3)
  happyBirthday,
  jingleBells,
  whenTheSaints,
];

// MARK: - 8 Pro Challenge Classics (Ages 7–10, Public Domain, C4–C5)

export const furElise: PracticeSong = makeSong(
  {
    id: 'fur-elise',
    title: 'Für Elise (Theme)',
    subtitle: 'Beethoven’s iconic classical turn in F minor',
    emoji: '🎹',
    difficulty: 'superstar',
    baseBpm: 96,
    bandMate: 'synthUnicorn',
    proPack: true,
  },
  [
    // Phrase 1: exact Beethoven semitone intervals transposed to F minor (C5..C4)
    [C5, 0.5, 'Da-', 5],
    [B4, 0.5, 'da', 4],
    [C5, 0.5, 'da-', 5],
    [B4, 0.5, 'da', 4],
    [C5, 0.5, 'da', 5],
    [G4, 0.5, 'di', 2],
    [Bb4, 0.5, 'da', 4],
    [Ab4, 0.5, 'da', 3],
    [F4, 1.5, 'da...', 1],
    // Phrase 2: F minor arpeggio to dominant G
    [C4, 0.5, 'rise', 1],
    [F4, 0.5, 'up', 2],
    [Ab4, 0.5, 'high', 4],
    [G4, 1.5, 'now...', 3],
    // Phrase 3: C major leading-tone lift to Ab
    [C4, 0.5, 'soft', 1],
    [E4, 0.5, 'and', 2],
    [G4, 0.5, 'bright', 3],
    [Ab4, 1.5, 'sing...', 4],
    // Pickup & Phrase 4 reprise
    [C4, 0.5, 'and', 1],
    [C5, 0.5, 'Da-', 5],
    [B4, 0.5, 'da', 4],
    [C5, 0.5, 'da-', 5],
    [B4, 0.5, 'da', 4],
    [C5, 0.5, 'da', 5],
    [G4, 0.5, 'di', 2],
    [Bb4, 0.5, 'da', 4],
    [Ab4, 0.5, 'da', 3],
    [F4, 1.5, 'da...', 1],
    // Phrase 5: F minor answer
    [C4, 0.5, 'rise', 1],
    [F4, 0.5, 'up', 2],
    [Ab4, 0.5, 'high', 4],
    [G4, 1.5, 'now...', 3],
    // Cadence home to F4
    [C4, 0.5, 'home', 1],
    [Ab4, 0.5, 'to', 4],
    [G4, 0.5, 'rest', 3],
    [F4, 2.0, 'fine!', 2],
  ]
);

export const mountainKing: PracticeSong = makeSong(
  {
    id: 'mountain-king',
    title: 'Hall of the Mountain King',
    subtitle: 'Sneaky Grieg crescendo in C minor',
    emoji: '🏔️',
    difficulty: 'superstar',
    baseBpm: 112,
    bandMate: 'dinoDrummer',
    proPack: true,
  },
  [
    // Bar 1: iconic C-minor tiptoe motif
    [C4, 0.5, 'Tip-', 1],
    [D4, 0.5, 'toe', 2],
    [Eb4, 0.5, 'in', 3],
    [F4, 0.5, 'the', 4],
    [G4, 0.5, 'cave,', 5],
    [Eb4, 0.5, 'sneak', 3],
    [G4, 1.0, 'by!', 5],
    // Bar 2: descending chromatic tritone cells
    [Fs4, 0.5, 'Watch', 4],
    [D4, 0.5, 'out', 2],
    [Fs4, 1.0, 'low!', 4],
    [F4, 0.5, 'Qui-', 4],
    [Db4, 0.5, 'et', 1],
    [F4, 1.0, 'now!', 4],
    // Bar 3–4: climb to High C and sweep down
    [C4, 0.5, 'Tip-', 1],
    [D4, 0.5, 'toe', 2],
    [Eb4, 0.5, 'up', 3],
    [F4, 0.5, 'the', 4],
    [G4, 0.5, 'hall', 4],
    [Eb4, 0.5, 'so', 2],
    [G4, 0.5, 'high', 3],
    [C5, 0.5, 'now!', 5],
    [Bb4, 0.5, 'Run', 4],
    [G4, 0.5, 'back', 3],
    [Eb4, 0.5, 'down', 2],
    [G4, 0.5, 'the', 3],
    [Bb4, 2.0, 'hall!', 4],
    // Bar 5–6: dramatic finale sprint home to C4
    [C4, 0.5, 'Fast-', 1],
    [D4, 0.5, 'er', 2],
    [Eb4, 0.5, 'through', 3],
    [F4, 0.5, 'the', 4],
    [G4, 0.5, 'hall', 4],
    [Eb4, 0.5, 'we', 2],
    [G4, 0.5, 'race', 3],
    [C5, 0.5, 'to', 5],
    [Bb4, 0.5, 'beat', 4],
    [G4, 0.5, 'the', 3],
    [Eb4, 0.5, 'King', 2],
    [D4, 0.5, 'right', 2],
    [C4, 2.0, 'now!', 1],
  ]
);

export const greensleeves: PracticeSong = makeSong(
  {
    id: 'greensleeves',
    title: 'Greensleeves',
    subtitle: 'Timeless 3/4 folk ballad in D minor',
    emoji: '🍃',
    difficulty: 'groovy',
    baseBpm: 96,
    bandMate: 'sillyParrot',
    proPack: true,
  },
  [
    // Verse (D minor, 3/4 feel)
    [D4, 1.0, 'A-', 2],
    [F4, 2.0, 'las,', 3],
    [G4, 1.0, 'my', 4],
    [A4, 1.5, 'love,', 5],
    [Bb4, 0.5, 'you', 5],
    [A4, 1.0, 'do', 4],
    [G4, 2.0, 'me', 3],
    [E4, 1.0, 'wrong,', 2],
    [C4, 1.5, 'To', 1],
    [D4, 0.5, 'cast', 2],
    [E4, 1.0, 'me', 3],
    [F4, 2.0, 'off', 4],
    [D4, 1.0, 'dis-', 2],
    [D4, 1.5, 'cour-', 2],
    [Cs4, 0.5, 'teous-', 1],
    [D4, 1.0, 'ly,', 2],
    [E4, 2.0, 'so', 3],
    [Cs4, 1.0, 'long,', 1],
    [D4, 3.0, 'oh!', 2],
    // Chorus (soaring to High C with Dorian B-natural, exact 3/4 dotted half!)
    [C5, 3.0, 'Green-', 5],
    [C5, 1.5, 'sleeves', 5],
    [B4, 0.5, 'was', 4],
    [A4, 1.0, 'all', 3],
    [G4, 2.0, 'my', 2],
    [E4, 1.0, 'joy,', 1],
    [C4, 1.5, 'Green-', 1],
    [D4, 0.5, 'sleeves', 2],
    [E4, 1.0, 'was', 3],
    [F4, 2.0, 'my', 4],
    [D4, 1.0, 'de-', 2],
    [E4, 2.0, 'light', 3],
    [Cs4, 1.0, 'to-', 1],
    [D4, 3.0, 'day!', 2],
  ]
);

export const canCan: PracticeSong = makeSong(
  {
    id: 'can-can',
    title: 'Can-Can (Infernal Galop)',
    subtitle: 'Joyful high-speed Offenbach sprint!',
    emoji: '🎪',
    difficulty: 'superstar',
    baseBpm: 124,
    bandMate: 'dinoDrummer',
    proPack: true,
  },
  [
    // Phrase 1
    [C4, 2.0, 'Hey!', 1],
    [D4, 0.5, 'Off', 2],
    [F4, 0.5, 'we', 4],
    [E4, 0.5, 'go', 3],
    [D4, 0.5, 'now,', 2],
    [G4, 1.0, 'kick!', 4],
    [G4, 1.0, 'Kick!', 4],
    [G4, 0.5, 'Step', 4],
    [A4, 0.5, 'up', 5],
    [E4, 0.5, 'and', 2],
    [F4, 0.5, 'jump!', 3],
    // Phrase 2: cascading scale from High C
    [D4, 1.0, 'Spin!', 2],
    [D4, 1.0, 'Spin!', 2],
    [D4, 0.5, 'Here', 2],
    [F4, 0.5, 'comes', 4],
    [E4, 0.5, 'the', 3],
    [D4, 0.5, 'big', 2],
    [C4, 0.5, 'jump', 1],
    [C5, 0.5, 'high', 5],
    [B4, 0.5, 'then', 4],
    [A4, 0.5, 'run', 3],
    [G4, 0.5, 'all', 2],
    [F4, 0.5, 'the', 4],
    [E4, 0.5, 'way', 3],
    [D4, 0.5, 'down!', 2],
    // Phrase 3: triumphant reprise
    [C4, 2.0, 'Hey!', 1],
    [D4, 0.5, 'One', 2],
    [F4, 0.5, 'more', 4],
    [E4, 0.5, 'time', 3],
    [D4, 0.5, 'now,', 2],
    [G4, 1.0, 'kick!', 4],
    [G4, 1.0, 'Kick!', 4],
    [G4, 0.5, 'Step', 4],
    [A4, 0.5, 'up', 5],
    [E4, 0.5, 'and', 2],
    [F4, 0.5, 'jump!', 3],
    // Phrase 4: grand finish
    [D4, 1.0, 'Spin!', 2],
    [D4, 1.0, 'Spin!', 2],
    [D4, 0.5, 'Clap', 2],
    [F4, 0.5, 'your', 4],
    [E4, 0.5, 'hands', 3],
    [D4, 0.5, 'and', 2],
    [C4, 0.5, 'ta-', 1],
    [G4, 0.5, 'da,', 5],
    [E4, 0.5, 'take', 3],
    [D4, 0.5, 'a', 2],
    [C4, 2.0, 'bow!', 1],
  ]
);

export const theEntertainer: PracticeSong = makeSong(
  {
    id: 'the-entertainer',
    title: 'The Entertainer',
    subtitle: 'Bouncy Scott Joplin ragtime groove',
    emoji: '🎩',
    difficulty: 'superstar',
    baseBpm: 104,
    bandMate: 'bassBear',
    proPack: true,
  },
  [
    // Iconic chromatic ragtime pickup & syncopated octave-leap hook
    [D4, 0.5, 'Scoot', 1],
    [Eb4, 0.5, 'on', 2],
    [E4, 0.5, 'up,', 2],
    [C5, 1.0, 'bop!', 5],
    [E4, 0.5, 'and', 2],
    [C5, 1.0, 'bop!', 5],
    [E4, 0.5, 'and', 2],
    [C5, 2.0, 'swing!', 5],
    // Ragtime chromatic walk-up answer
    [C4, 0.5, 'Walk', 1],
    [D4, 0.5, 'it', 2],
    [Eb4, 0.5, 'up', 3],
    [E4, 0.5, 'with', 3],
    [C4, 0.5, 'that', 1],
    [D4, 0.5, 'rag-', 2],
    [E4, 1.0, 'time', 3],
    [D4, 0.5, 'step', 2],
    [E4, 0.5, 'and', 3],
    [C4, 1.5, 'pop!', 1],
    // Hook reprise
    [D4, 0.5, 'Scoot', 1],
    [Eb4, 0.5, 'on', 2],
    [E4, 0.5, 'up,', 2],
    [C5, 1.0, 'bop!', 5],
    [E4, 0.5, 'and', 2],
    [C5, 1.0, 'bop!', 5],
    [E4, 0.5, 'and', 2],
    [C5, 2.0, 'swing!', 5],
    // Classic Joplin A-G-F#-A-C turnaround to C4
    [A4, 0.5, 'Tip', 4],
    [G4, 0.5, 'your', 3],
    [Fs4, 0.5, 'hat', 2],
    [A4, 0.5, 'and', 4],
    [C5, 1.0, 'grin,', 5],
    [A4, 0.5, 'slide', 4],
    [G4, 0.5, 'on', 3],
    [E4, 0.5, 'home', 2],
    [D4, 0.5, 'right', 2],
    [C4, 2.0, 'now!', 1],
  ]
);

export const turkishMarch: PracticeSong = makeSong(
  {
    id: 'turkish-march',
    title: 'Turkish March',
    subtitle: 'Crisp Mozart turns & black keys',
    emoji: '⚡',
    difficulty: 'superstar',
    baseBpm: 108,
    bandMate: 'synthUnicorn',
    proPack: true,
  },
  [
    // Motif 1 (D minor — exact Mozart intervals, 4/4 alignment)
    [E4, 0.5, 'Turn', 3],
    [D4, 0.5, 'and', 2],
    [Cs4, 0.5, 'spark-', 1],
    [D4, 0.5, 'le', 2],
    [F4, 2.0, 'march!', 4],
    // Motif 2
    [G4, 0.5, 'Step', 3],
    [F4, 0.5, 'up', 2],
    [E4, 0.5, 'fast-', 1],
    [F4, 0.5, 'er', 2],
    [A4, 2.0, 'march!', 4],
    // Motif 3: famous Mozart double-twirl up to High C
    [Bb4, 0.5, 'Twirl', 4],
    [A4, 0.5, 'a-', 3],
    [Gs4, 0.5, 'round', 2],
    [A4, 0.5, 'and', 3],
    [Bb4, 0.5, 'twirl', 4],
    [A4, 0.5, 'a-', 3],
    [Gs4, 0.5, 'gain', 2],
    [A4, 0.5, 'to', 3],
    [C5, 2.0, 'top!', 5],
    // Crisp classical march cadence back to D4
    [A4, 0.5, 'March', 3],
    [C5, 0.5, 'high,', 5],
    [Bb4, 0.5, 'step', 4],
    [A4, 0.5, 'down', 3],
    [G4, 0.5, 'in', 2],
    [A4, 0.5, 'time,', 3],
    [G4, 0.5, 'step', 4],
    [F4, 0.5, 'down', 3],
    [E4, 0.5, 'so', 2],
    [F4, 0.5, 'crisp,', 3],
    [E4, 0.5, 'and', 3],
    [D4, 0.5, 'land', 2],
    [Cs4, 0.5, 'it', 1],
    [D4, 2.0, 'now!', 2],
  ]
);

export const minuetInG: PracticeSong = makeSong(
  {
    id: 'minuet-in-g',
    title: 'Minuet in G',
    subtitle: 'Graceful 3/4 Baroque dance (in C)',
    emoji: '👑',
    difficulty: 'groovy',
    baseBpm: 102,
    bandMate: 'sillyParrot',
    proPack: true,
  },
  [
    // Bars 1–2 (100% exact Petzold/Bach intervals transposed to C major)
    [G4, 1.0, 'Dance', 5],
    [C4, 0.5, 'a', 1],
    [D4, 0.5, 'grace-', 2],
    [E4, 0.5, 'ful', 3],
    [F4, 0.5, 'step,', 4],
    [G4, 1.0, 'turn,', 5],
    [C4, 1.0, 'bow,', 1],
    [C4, 1.0, 'bow!', 1],
    // Bars 3–4: soaring up to High C
    [A4, 1.0, 'Glide', 3],
    [F4, 0.5, 'up', 1],
    [G4, 0.5, 'to', 2],
    [A4, 0.5, 'the', 3],
    [B4, 0.5, 'top,', 4],
    [C5, 1.0, 'high,', 5],
    [C4, 1.0, 'low,', 1],
    [C4, 1.0, 'low!', 1],
    // Bars 5–6: elegant Baroque sequence
    [F4, 1.0, 'Float', 4],
    [G4, 0.5, 'up', 5],
    [F4, 0.5, 'and', 4],
    [E4, 0.5, 'soft-', 3],
    [D4, 0.5, 'ly', 2],
    [E4, 1.0, 'sway', 3],
    [F4, 0.5, 'down', 4],
    [E4, 0.5, 'in', 3],
    [D4, 0.5, 'three-', 2],
    [C4, 0.5, 'beat', 1],
    // Bars 7–8: poised cadence on C4
    [D4, 1.0, 'time', 2],
    [E4, 0.5, 'and', 3],
    [F4, 0.5, 'curt-', 4],
    [D4, 1.0, 'sy', 2],
    [C4, 3.0, 'home!', 1],
  ]
);

export const canonInC: PracticeSong = makeSong(
  {
    id: 'canon-in-c',
    title: "Pachelbel's Canon",
    subtitle: 'Flowing Baroque canon in F major',
    emoji: '🎻',
    difficulty: 'groovy',
    baseBpm: 92,
    bandMate: 'bassBear',
    proPack: true,
  },
  [
    // Part 1: iconic half-note canon theme (exact intervals in F major)
    [A4, 2.0, 'Soar', 5],
    [G4, 2.0, 'soft', 4],
    [F4, 2.0, 'and', 3],
    [E4, 2.0, 'clear,', 2],
    [D4, 2.0, 'flow', 2],
    [C4, 2.0, 'down', 1],
    [D4, 2.0, 'and', 2],
    [E4, 2.0, 'rise,', 3],
    // Part 2: flowing Baroque eighth-note canon variation
    [F4, 0.5, 'Like', 2],
    [A4, 0.5, 'a', 4],
    [G4, 0.5, 'ri-', 3],
    [F4, 0.5, 'ver', 2],
    [E4, 0.5, 'gen-', 2],
    [G4, 0.5, 'tly', 4],
    [F4, 0.5, 'run-', 3],
    [E4, 0.5, 'ning,', 2],
    [D4, 0.5, 'notes', 2],
    [F4, 0.5, 'keep', 4],
    [E4, 0.5, 'flow-', 3],
    [D4, 0.5, 'ing', 2],
    [C4, 0.5, 'soft', 1],
    [E4, 0.5, 'and', 3],
    [D4, 0.5, 'sweet', 2],
    [C4, 0.5, 'now,', 1],
    [D4, 0.5, 'climb', 1],
    [F4, 0.5, 'up', 2],
    [Bb4, 0.5, 'bright', 4],
    [A4, 0.5, 'and', 3],
    [A4, 0.5, 'reach', 3],
    [C5, 0.5, 'the', 5],
    [Bb4, 0.5, 'sky', 4],
    [A4, 0.5, 'high,', 3],
    [Bb4, 0.5, 'glide', 4],
    [A4, 0.5, 'back', 3],
    [G4, 0.5, 'down', 2],
    [F4, 0.5, 'so', 1],
    [G4, 0.5, 'calm', 3],
    [A4, 0.5, 'and', 4],
    [G4, 0.5, 'warm', 3],
    [E4, 0.5, 'right', 2],
    [F4, 2.0, 'home!', 3],
  ]
);

export const PRO_PRACTICE_SONGS: readonly PracticeSong[] = [
  furElise,
  mountainKing,
  greensleeves,
  canCan,
  theEntertainer,
  turkishMarch,
  minuetInG,
  canonInC,
];

export const ALL_BUILTIN_PRACTICE_SONGS: readonly PracticeSong[] = [
  ...PRACTICE_SONGS,
  ...PRO_PRACTICE_SONGS,
];

export function getPracticeSongById(id: string): PracticeSong | undefined {
  return ALL_BUILTIN_PRACTICE_SONGS.find((song) => song.id === id);
}

// MARK: - 4 Gentle Web Keyboard Explorer Lessons (Touch, Click & Keys Friendly)

export const EXPLORER_MAGIC_CHORDS: readonly MagicChordTarget[] = [
  {
    id: 'C',
    name: 'C Magic Chord',
    midiNotes: [C4, E4, G4],
    accentHex: '#FF595E',
  },
  {
    id: 'F',
    name: 'F Magic Chord',
    midiNotes: [F4, A4, C5],
    accentHex: '#34D399',
  },
  {
    id: 'G',
    name: 'G Magic Chord',
    midiNotes: [D4, G4, B4],
    accentHex: '#38BDF8',
  },
];

export const PRACTICE_LESSONS: readonly PracticeLesson[] = [
  {
    id: 'rainbowNotes',
    number: 1,
    title: 'Rainbow Notes',
    shortTitle: '1. Rainbow Notes',
    emoji: '🌈',
    subtitle: 'Spot the 2 black keys landmark to find C, D, and E',
    kind: 'sequence',
    showTwoBlackKeysLandmark: true,
    initialCoachMessage:
      'Spot the 2 black twins! Red C sits right to their left. Tap C!',
    completionMessage: 'You know C, D, and E! Ready to play songs!',
    completionCallout: 'awesome-riff',
    sequence: [
      { midiNote: C4, finger: 1, prompt: 'Tap red C beside the 2 black twins!' },
      { midiNote: D4, finger: 2, prompt: 'Awesome C! Now find orange D right between the 2 black twins!' },
      { midiNote: E4, finger: 3, prompt: 'Great D! Now tap yellow E right beside the second black twin!' },
      { midiNote: C4, finger: 1, prompt: 'Woohoo! Play all three in a row: start on C!' },
      { midiNote: D4, finger: 2, prompt: 'Nice! Next up: orange D!' },
      { midiNote: E4, finger: 3, prompt: 'One more! Finish on sunny yellow E!' },
    ],
    fingerBadges: {
      [C4]: 1,
      [D4]: 2,
      [E4]: 3,
    },
  },
  {
    id: 'highAndLow',
    number: 2,
    title: 'High & Low',
    shortTitle: '2. High & Low',
    emoji: '🐻',
    subtitle: 'Jump between deep Bass Bear notes and sparkly high notes!',
    kind: 'sequence',
    showTwoBlackKeysLandmark: false,
    initialCoachMessage:
      'Low notes rumble like Bass Bear, high notes sparkle like Synth Unicorn! Start on low C!',
    completionMessage: 'High and low superstar! You know your way across the keys!',
    completionCallout: 'awesome-riff',
    sequence: [
      { midiNote: C4, finger: 1, prompt: 'Start low on C4!' },
      { midiNote: C5, finger: 5, prompt: 'Leap all the way up to sparkly High C!' },
      { midiNote: C4, finger: 1, prompt: 'Bounce back down to low C!' },
      { midiNote: G4, finger: 4, prompt: 'Jump to sky-blue G in the middle!' },
      { midiNote: C5, finger: 5, prompt: 'Reach up high to High C!' },
      { midiNote: G4, finger: 4, prompt: 'Step down to G!' },
      { midiNote: E4, finger: 3, prompt: 'Step down to yellow E!' },
      { midiNote: C4, finger: 1, prompt: 'Land softly home on low C!' },
    ],
    fingerBadges: {
      [C4]: 1,
      [E4]: 3,
      [G4]: 4,
      [C5]: 5,
    },
  },
  {
    id: 'bouncyRhythm',
    number: 3,
    title: 'Bouncy Rhythm',
    shortTitle: '3. Bouncy Rhythm',
    emoji: '🦖',
    subtitle: 'Walk up and down C-D-E-F-G with a steady 5-finger bounce',
    kind: 'sequence',
    showTwoBlackKeysLandmark: false,
    initialCoachMessage:
      'Put thumb (1) on C! Walk up 1-2-3-4-5 and bounce right back down!',
    completionMessage: '5-Finger Rhythm Champion! Up and down like a pro!',
    completionCallout: 'awesome-riff',
    sequence: [
      { midiNote: C4, finger: 1, prompt: 'Step 1: Finger 1 on C!' },
      { midiNote: D4, finger: 2, prompt: 'Walking up! Finger 2 on D!' },
      { midiNote: E4, finger: 3, prompt: 'Walking up! Finger 3 on E!' },
      { midiNote: F4, finger: 4, prompt: 'Walking up! Finger 4 on F!' },
      { midiNote: G4, finger: 5, prompt: 'Top of the hill! Finger 5 on G!' },
      { midiNote: F4, finger: 4, prompt: 'Walking back down! Finger 4 on F!' },
      { midiNote: E4, finger: 3, prompt: 'Walking back down! Finger 3 on E!' },
      { midiNote: D4, finger: 2, prompt: 'Walking back down! Finger 2 on D!' },
      { midiNote: C4, finger: 1, prompt: 'Home stretch! Finger 1 on C!' },
    ],
    fingerBadges: {
      [C4]: 1,
      [D4]: 2,
      [E4]: 3,
      [F4]: 4,
      [G4]: 5,
    },
  },
  {
    id: 'magicChords',
    number: 4,
    title: 'Magic Chords',
    shortTitle: '4. Magic Chords',
    emoji: '✨',
    subtitle: 'Press 3 glowing keys together to light up the whole band!',
    kind: 'chords',
    showTwoBlackKeysLandmark: false,
    initialCoachMessage:
      'Press C + E + G together (or tap them quickly) to make the C Magic Chord!',
    completionMessage:
      'All 4 Bandmates lit up! You unlocked the Magic Chords!',
    completionCallout: 'mega-groove',
    chords: [...EXPLORER_MAGIC_CHORDS],
    fingerBadges: {
      [C4]: 1,
      [E4]: 3,
      [G4]: 5,
    },
  },
];

export function getPracticeLessonById(
  id: PracticeLessonId
): PracticeLesson {
  return PRACTICE_LESSONS.find((lesson) => lesson.id === id) ?? PRACTICE_LESSONS[0];
}
