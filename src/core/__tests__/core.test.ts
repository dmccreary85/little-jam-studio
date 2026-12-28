import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_BAND_MEMBERS,
  ALL_SFX_PADS,
  AUTOSAVE_DRAFT_KEY,
  BandMemberMeta,
  CalloutMeta,
  DRUM_STEP_COUNT,
  FreePlayMusicTheory,
  MAX_PARROT_CLIPS,
  MagicChord,
  MusicalPalette,
  PRACTICE_LESSONS,
  PRACTICE_SONGS,
  PRODUCER_MISSIONS,
  PRO_PRACTICE_SONGS,
  STAGE_CURTAIN_URL,
  SfxPadMeta,
  STUDIO_PALETTES,
  SurpriseBeatGenerator,
  addNoteToLayer,
  addParrotTake,
  addRecordedLayer,
  audibleBassNotes,
  audibleSynthNotes,
  autoFingerForMidi,
  buildAiSongPrompt,
  clampBpm,
  cozyMarimba,
  createBlankSong,
  createDrumPattern,
  createDrumPattern16,
  createInitialProducerState,
  createLayer,
  createNoteEvent,
  createStarterSong,
  createStudioStorage,
  deleteLayer,
  deleteNote,
  deleteParrotClip,
  detectedNoteLabel,
  dinoStomp,
  drumPatternActiveLanesAtStep,
  drumPatternHitCount,
  drumPatternsEqual,
  duplicateSectionAToB,
  evaluateProducerMission,
  exportPracticeSongJson,
  foldMidiToPracticeRange,
  freqToMidi,
  getPracticeLessonById,
  getPracticeSongById,
  getProducerMission,
  getProducerPromptText,
  getSfxPadsForVibe,
  handleProducerEvent,
  isBlackKey,
  isDrumPatternEmpty,
  isMemberAudible,
  midiToFreq,
  nextParrotStartBeat,
  noteLetter,
  noteMatches,
  nudgeLayer,
  parseImportedSongText,
  parseMidiFileToSongNotes,
  parseNoteTextToSongNotes,
  parsePracticeSongJson,
  parrotClipSoundsAtBeat,
  practiceNoteColor,
  quantiseLayer,
  selectParrotClip,
  songHasContentForMember,
  songIsEmpty,
  songNotesToNoteText,
  spaceFunk,
  startProducerMission,
  swapLayerVoice,
  switchSongSection,
  syncDrum8CellInto16,
  toggleDrumStep,
  toggleLayerMute,
  unicornPop,
  updateParrotClip,
  wrappedBeat,
} from '../index';
import type { SavedSampleRecord, SongProject } from '../types';

afterEach(() => {
  vi.unstubAllGlobals();
});

// MARK: - Models, Starters & Drum Patterns

describe('Core Models & Starter Songs', () => {
  it('creates blank songs with vibe-appropriate defaults and BPM clamping', () => {
    const show = createBlankSong('showtime');
    expect(show.title).toBe('New Song');
    expect(show.bpm).toBe(110);
    expect(show.synthVoice).toBe('sparkleKeytar');
    expect(songIsEmpty(show)).toBe(true);

    const cozy = createBlankSong('cozyCraft');
    expect(cozy.bpm).toBe(88);
    expect(cozy.synthVoice).toBe('kalimbaBell');

    expect(clampBpm(20)).toBe(60);
    expect(clampBpm(220)).toBe(160);
    expect(clampBpm(105)).toBe(105);
    expect(wrappedBeat(-1)).toBe(15);
    expect(wrappedBeat(16)).toBe(0);
    expect(wrappedBeat(18.5)).toBe(2.5);
  });

  it('builds all 4 curated starter songs with exact notes, drums, vibes, and Starter layers', () => {
    const dino = dinoStomp();
    expect(dino.title).toBe('Dino Stomp');
    expect(dino.bpm).toBe(110);
    expect(dino.vibe).toBe('showtime');
    expect(dino.synthVoice).toBe('sparkleKeytar');
    expect(dino.bassNotes).toHaveLength(11);
    expect(dino.synthNotes).toHaveLength(11);
    expect(drumPatternHitCount(dino.drumPattern)).toBe(16);
    expect(dino.bassLayers).toHaveLength(1);
    expect(dino.bassLayers[0].name).toBe('Starter');
    expect(dino.synthLayers).toHaveLength(1);
    expect(dino.synthLayers[0].name).toBe('Starter');
    expect(
      dino.bassNotes.every((n) => n.layerID === dino.bassLayers[0].id)
    ).toBe(true);

    const funk = spaceFunk();
    expect(funk.bpm).toBe(105);
    expect(funk.synthVoice).toBe('spaceSynth');
    expect(funk.bassNotes).toHaveLength(11);
    expect(funk.synthNotes).toHaveLength(9);
    expect(drumPatternHitCount(funk.drumPattern)).toBe(12);

    const pop = unicornPop();
    expect(pop.bpm).toBe(115);
    expect(pop.bassNotes).toHaveLength(5);
    expect(pop.synthNotes).toHaveLength(10);
    expect(drumPatternHitCount(pop.drumPattern)).toBe(11);

    const cozy = cozyMarimba();
    expect(cozy.bpm).toBe(88);
    expect(cozy.vibe).toBe('cozyCraft');
    expect(cozy.synthVoice).toBe('kalimbaBell');
    expect(cozy.bassNotes).toHaveLength(4);
    expect(cozy.synthNotes).toHaveLength(9);
    expect(drumPatternHitCount(cozy.drumPattern)).toBe(7);

    expect(createStarterSong('cozyMarimba').title).toBe('Cozy Marimba');
  });

  it('handles drum toggles, active lanes, and SurpriseBeatGenerator without repeating current beat', () => {
    let pattern = createDrumPattern({ kick: [0, 4], snare: [2, 6] });
    expect(isDrumPatternEmpty(pattern)).toBe(false);
    expect(drumPatternActiveLanesAtStep(pattern, 0)).toEqual(['kick']);
    expect(drumPatternActiveLanesAtStep(pattern, 2)).toEqual(['snare']);
    expect(pattern.kick).toHaveLength(DRUM_STEP_COUNT);

    pattern = toggleDrumStep(pattern, 'kick', 0);
    expect(pattern.kick[0]).toBe(false);
    expect(drumPatternHitCount(pattern)).toBe(3);

    expect(SurpriseBeatGenerator.presets).toHaveLength(6);
    for (const preset of SurpriseBeatGenerator.presets) {
      const next = SurpriseBeatGenerator.nextBeat(preset, () => 0.3);
      expect(drumPatternsEqual(preset, next)).toBe(false);
    }
  });

  it('exposes complete asset metadata for WebP sprites, 12 MP3 SFX pads, 7 callouts, and 4 Magic Chords', () => {
    expect(Object.keys(BandMemberMeta)).toHaveLength(4);
    for (const member of ALL_BAND_MEMBERS) {
      expect(BandMemberMeta[member].spriteUrl).toMatch(/^\/assets\/sprites\/.+\.webp$/);
      expect(BandMemberMeta[member].spriteFilename).toMatch(/\.webp$/);
    }
    expect(BandMemberMeta.dinoDrummer.spriteUrl).toBe(
      '/assets/sprites/dino-drummer.webp'
    );
    expect(STAGE_CURTAIN_URL).toBe('/assets/sprites/stage-curtain-frame.webp');

    expect(ALL_SFX_PADS).toHaveLength(12);
    expect(getSfxPadsForVibe('showtime')).toHaveLength(6);
    expect(getSfxPadsForVibe('cozyCraft')).toHaveLength(6);
    for (const pad of ALL_SFX_PADS) {
      expect(pad.url).toMatch(/^\/assets\/sfx\/.+\.mp3$/);
      expect(pad.filename).toMatch(/\.mp3$/);
    }
    expect(SfxPadMeta.dinoRoar.url).toBe('/assets/sfx/dino-roar.mp3');
    expect(Object.keys(CalloutMeta)).toHaveLength(7);
    expect(CalloutMeta['count-in'].url).toBe('/assets/callouts/count-in.mp3');
    expect(MagicChord).toHaveLength(4);
    expect(MagicChord[0].midiNotes).toEqual([60, 64, 67]);
  });

  it('evaluates solo/mute audibility and custom sample note label', () => {
    let song = dinoStomp();
    expect(songHasContentForMember(song, 'dinoDrummer')).toBe(true);
    expect(songHasContentForMember(song, 'sillyParrot')).toBe(false);
    expect(isMemberAudible(song, 'bassBear')).toBe(true);

    song = { ...song, mutedMembers: ['bassBear'] };
    expect(isMemberAudible(song, 'bassBear')).toBe(false);
    expect(isMemberAudible(song, 'dinoDrummer')).toBe(true);

    song = { ...song, soloMember: 'bassBear' };
    expect(isMemberAudible(song, 'bassBear')).toBe(true);
    expect(isMemberAudible(song, 'dinoDrummer')).toBe(false);

    expect(
      detectedNoteLabel({
        id: '1',
        name: 'Meow',
        emoji: '🐱',
        filename: 'sample-1.wav',
        rootMidiNote: 69,
        detectedPitchHz: 440,
        loopEnabled: false,
        durationSec: 0.5,
      })
    ).toBe('A4');
  });
});

// MARK: - Layer CRUD, Quantise & Nudge

describe('TrackLayer CRUD, Quantise & Nudge', () => {
  it('adds recorded layers, mutes/unmutes, swaps voice, nudges, quantises, paints, and deletes cleanly', () => {
    let song = createBlankSong('showtime');
    const take1 = [
      createNoteEvent({
        id: 'n1',
        midiNote: 60,
        startBeat: 0.12,
        durationBeats: 0.5,
        instrumentVoice: 'sparkleKeytar',
      }),
      createNoteEvent({
        id: 'n2',
        midiNote: 64,
        startBeat: 15.88,
        durationBeats: 0.08,
        instrumentVoice: 'sparkleKeytar',
      }),
    ];

    song = addRecordedLayer(song, 'synthUnicorn', take1);
    expect(song.synthLayers).toHaveLength(1);
    expect(song.synthLayers[0].name).toBe('Sparkle Keytar 1');
    const layer1Id = song.synthLayers[0].id;
    expect(audibleSynthNotes(song)).toHaveLength(2);

    // Mute layer -> audible notes drop to 0 while stored notes remain
    song = toggleLayerMute(song, 'synthUnicorn', layer1Id);
    expect(song.synthLayers[0].isMuted).toBe(true);
    expect(audibleSynthNotes(song)).toHaveLength(0);
    expect(song.synthNotes).toHaveLength(2);

    // Unmute
    song = toggleLayerMute(song, 'synthUnicorn', layer1Id);
    expect(audibleSynthNotes(song)).toHaveLength(2);

    // Quantise to 0.5-beat grid: 0.12 -> 0.0, 15.88 -> 16.0 wrapped to 0.0, duration >= 0.125
    song = quantiseLayer(song, 'synthUnicorn', layer1Id, 0.5);
    const n1 = song.synthNotes.find((n) => n.id === 'n1')!;
    const n2 = song.synthNotes.find((n) => n.id === 'n2')!;
    expect(n1.startBeat).toBe(0);
    expect(n2.startBeat).toBe(0);
    expect(n2.durationBeats).toBe(0.125);

    // Nudge backward by -1 beat wraps 0 -> 15
    song = nudgeLayer(song, 'synthUnicorn', layer1Id, -1);
    expect(song.synthNotes.every((n) => n.startBeat === 15)).toBe(true);

    // Swap voice updates both layer and its notes
    song = swapLayerVoice(song, layer1Id, 'spaceSynth');
    expect(song.synthLayers[0].voice).toBe('spaceSynth');
    expect(
      song.synthNotes.every((n) => n.instrumentVoice === 'spaceSynth')
    ).toBe(true);

    // Add a note into layer & delete another
    song = addNoteToLayer(song, 'synthUnicorn', layer1Id, {
      id: 'n3',
      midiNote: 67,
      startBeat: 4,
      durationBeats: 1,
    });
    expect(song.synthNotes).toHaveLength(3);
    expect(song.synthNotes.find((n) => n.id === 'n3')?.instrumentVoice).toBe(
      'spaceSynth'
    );

    song = deleteNote(song, 'synthUnicorn', 'n1');
    expect(song.synthNotes).toHaveLength(2);

    // Create a second bass layer and delete synth layer
    const created = createLayer(song, 'bassBear');
    song = created.project;
    expect(created.layer?.name).toBe('Bass 1');
    song = addNoteToLayer(song, 'bassBear', created.layer!.id, {
      midiNote: 36,
      startBeat: 0,
    });
    expect(audibleBassNotes(song)).toHaveLength(1);

    song = deleteLayer(song, 'synthUnicorn', layer1Id);
    expect(song.synthLayers).toHaveLength(0);
    expect(song.synthNotes).toHaveLength(0);
  });
});

// MARK: - Silly Parrot 6-Clip Auto-Placement

describe('Silly Parrot 6-Clip Management & Auto-Placement', () => {
  it('places up to 6 clips across open bars, refuses 7th quick clip, allows sync replace, and preserves FX on delete', () => {
    let song = createBlankSong('showtime', 120); // 1 beat = 0.5 sec
    song = {
      ...song,
      parrotDraft: {
        fx: 'squeakyParrot',
        startBeat: 0,
        repeatEveryBar: false,
        isQuickClip: true,
      },
    };

    // Clip 1 uses draft position 0 & FX squeakyParrot (duration 1s = 2 beats)
    const r1 = addParrotTake(song, {
      filename: 'parrot-1.wav',
      isQuickClip: true,
      durationSec: 1.0,
    });
    song = r1.project;
    expect(r1.clip?.startBeat).toBe(0);
    expect(r1.clip?.fx).toBe('squeakyParrot');
    expect(parrotClipSoundsAtBeat(r1.clip!, 0.5, 120)).toBe(true);
    expect(parrotClipSoundsAtBeat(r1.clip!, 4.0, 120)).toBe(false);

    // Next auto-placed start beat should skip beat 0 and land on Bar 2 (beat 4)
    expect(nextParrotStartBeat(song)).toBe(4);

    // Add clips 2..6 (total 6 clips)
    const expectedStarts = [4, 8, 12, 2, 6];
    for (let i = 0; i < expectedStarts.length; i++) {
      const res = addParrotTake(song, {
        filename: `parrot-${i + 2}.wav`,
        isQuickClip: true,
        durationSec: 0.5, // 1 beat at 120 BPM
      });
      song = res.project;
      expect(res.clip?.startBeat).toBe(expectedStarts[i]);
    }
    expect(song.parrotClips).toHaveLength(MAX_PARROT_CLIPS);

    // 7th quick clip is refused
    const refused = addParrotTake(song, {
      filename: 'parrot-7.wav',
      isQuickClip: true,
      durationSec: 0.5,
    });
    expect(refused.clip).toBeNull();
    expect(refused.project.parrotClips).toHaveLength(6);

    // Select clip #2 and record a 4-bar sync take -> replaces selected clip preserving its name
    const secondClip = song.parrotClips[1];
    song = selectParrotClip(song, secondClip.id);
    const replaced = addParrotTake(song, {
      filename: 'parrot-sync.wav',
      isQuickClip: false,
      durationSec: 8.0,
    });
    song = replaced.project;
    expect(song.parrotClips).toHaveLength(6);
    expect(replaced.clip?.name).toBe(secondClip.name);
    expect(replaced.clip?.startBeat).toBe(0);
    expect(replaced.clip?.isQuickClip).toBe(false);

    // Update & delete all clips -> last clip's FX is preserved in parrotDraft
    song = updateParrotClip(song, replaced.clip!.id, {
      fx: 'giantDino',
      isMuted: true,
    });
    expect(
      song.parrotClips.find((c) => c.id === replaced.clip!.id)?.fx
    ).toBe('giantDino');

    for (const clip of [...song.parrotClips]) {
      song = deleteParrotClip(song, clip.id);
    }
    expect(song.parrotClips).toHaveLength(0);
    expect(song.selectedParrotClipID).toBeNull();
    expect(song.parrotDraft.fx).toBe('squeakyParrot');
  });
});

// MARK: - Theme & Pitch Utilities

describe('Studio Theme & MusicalPalette', () => {
  it('provides exact Showtime and Cozy Craft tokens plus Rainbow note colors and pitch math', () => {
    expect(STUDIO_PALETTES.showtime.accent).toBe('#FF5E7E');
    expect(STUDIO_PALETTES.cozyCraft.accent).toBe('#E09F5A');
    expect(MusicalPalette.color(60)).toBe('#FF595E'); // C
    expect(MusicalPalette.color(64)).toBe('#FFCA3A'); // E
    expect(noteLetter(60)).toBe('C');
    expect(noteLetter(70)).toBe('A#');
    expect(isBlackKey(60)).toBe(false);
    expect(isBlackKey(61)).toBe(true);
    expect(midiToFreq(69)).toBeCloseTo(440, 4);
    expect(midiToFreq(60)).toBeCloseTo(261.6256, 3);
    expect(freqToMidi(440)).toBeCloseTo(69, 4);
    expect(noteMatches(48, 60, true)).toBe(true);
    expect(noteMatches(48, 60, false)).toBe(false);

    // Unified A (#9B5DE5 Royal Purple) and B (#FF66B3 Bubblegum Pink) across Studio, Free Play, and Practice
    expect(MusicalPalette.color(69)).toBe('#9B5DE5');
    expect(MusicalPalette.color(71)).toBe('#FF66B3');
    expect(practiceNoteColor(69, 'showtime')).toBe('#9B5DE5');
    expect(practiceNoteColor(71, 'showtime')).toBe('#FF66B3');
    expect(practiceNoteColor(69, 'cozyCraft')).toBe('#9B5DE5');
    expect(practiceNoteColor(71, 'cozyCraft')).toBe('#FF66B3');
    expect(FreePlayMusicTheory.sparkleColorHex(69, 'showtime')).toBe('#9B5DE5');
    expect(FreePlayMusicTheory.sparkleColorHex(71, 'showtime')).toBe('#FF66B3');
    expect(FreePlayMusicTheory.sparkleColorHex(69, 'cozyCraft')).toBe('#9B5DE5');
    expect(FreePlayMusicTheory.sparkleColorHex(71, 'cozyCraft')).toBe('#FF66B3');
  });
});

// MARK: - FreePlay Music Theory

describe('FreePlayMusicTheory', () => {
  it('clamps octave shifts, computes diatonic triads, chord names, and bouncing arpeggios', () => {
    expect(FreePlayMusicTheory.clampedOctaveShift(-5)).toBe(-1);
    expect(FreePlayMusicTheory.clampedOctaveShift(5)).toBe(1);
    expect(FreePlayMusicTheory.baseMidiNote(-1)).toBe(48);
    expect(FreePlayMusicTheory.baseMidiNote(0)).toBe(60);
    expect(FreePlayMusicTheory.baseMidiNote(1)).toBe(72);
    expect(FreePlayMusicTheory.rangeLabel(0, 'oneOctave')).toBe('C4–C5');
    expect(FreePlayMusicTheory.rangeLabel(0, 'twoOctaves')).toBe('C4–C6');

    expect(FreePlayMusicTheory.diatonicTriad(60)).toEqual([60, 64, 67]);
    expect(FreePlayMusicTheory.diatonicTriad(62)).toEqual([62, 65, 69]);
    expect(FreePlayMusicTheory.diatonicTriad(71)).toEqual([71, 74, 77]);
    expect(FreePlayMusicTheory.diatonicChordName(60)).toBe('C Major');
    expect(FreePlayMusicTheory.diatonicChordName(69)).toBe('A Minor');
    expect(FreePlayMusicTheory.diatonicChordName(71)).toBe('B Dim');

    expect(FreePlayMusicTheory.arpeggioPattern([60])).toEqual([
      60, 64, 67, 72, 67, 64,
    ]);
    expect(FreePlayMusicTheory.arpeggioStepNote([60], 7)).toBe(64);
    expect(FreePlayMusicTheory.arpeggioPattern([64, 60])).toEqual([
      60, 64, 72, 64,
    ]);
  });

  it('computes 1-octave and 2-octave keyboard layouts and normalized sparkle positions', () => {
    const oneOct = FreePlayMusicTheory.keyboardNotes(60, 'oneOctave');
    expect(oneOct.white).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(oneOct.blackSlots).toHaveLength(5);

    const twoOct = FreePlayMusicTheory.keyboardNotes(60, 'twoOctaves');
    expect(twoOct.white).toHaveLength(15);
    expect(twoOct.blackSlots).toHaveLength(10);

    expect(
      FreePlayMusicTheory.normalizedKeyCenterX(60, 60, 'oneOctave')
    ).toBeCloseTo(0.5 / 8, 5);
    expect(
      FreePlayMusicTheory.normalizedKeyCenterX(61, 60, 'oneOctave')
    ).toBeCloseTo(1.0 / 8, 5);
    expect(FreePlayMusicTheory.sparkleColorHex(60, 'showtime')).toBe('#FF595E');
    expect(FreePlayMusicTheory.sparkleColorHex(60, 'cozyCraft')).toBe('#E06D5D');
  });
});

// MARK: - Practice Songs & Web Keyboard Lessons

describe('Practice Song Library & Keyboard Explorer Lessons', () => {
  it('contains all 16 built-in songs sorted by difficulty with accurate C4-C5 metadata', () => {
    expect(PRACTICE_SONGS).toHaveLength(16);
    const expectedIds = [
      'twinkle-twinkle',
      'hot-cross-buns',
      'mary-had-a-little-lamb',
      'frere-jacques',
      'london-bridge',
      'wheels-on-the-bus',
      'baa-baa-black-sheep',
      'ode-to-joy',
      'old-macdonald',
      'row-your-boat',
      'itsy-bitsy-spider',
      'happy-and-you-know-it',
      'yankee-doodle',
      'happy-birthday',
      'jingle-bells',
      'when-the-saints',
    ];
    expect(PRACTICE_SONGS.map((s) => s.id)).toEqual(expectedIds);

    for (const song of PRACTICE_SONGS) {
      expect(getPracticeSongById(song.id)?.title).toBe(song.title);
      expect(song.notes.length).toBeGreaterThanOrEqual(14);
      expect(song.totalBeats).toBeGreaterThan(10);
      for (const note of song.notes) {
        expect(note.midiNote).toBeGreaterThanOrEqual(60);
        expect(note.midiNote).toBeLessThanOrEqual(72);
        expect(note.finger).toBeGreaterThanOrEqual(1);
        expect(note.finger).toBeLessThanOrEqual(5);
      }
    }

    // Songs in F major include Bb4 (MIDI 70)
    for (const id of [
      'happy-birthday',
      'itsy-bitsy-spider',
      'happy-and-you-know-it',
      'yankee-doodle',
    ]) {
      const s = getPracticeSongById(id)!;
      expect(s.notes.some((n) => n.midiNote === 70)).toBe(true);
    }

    // Rebranded Ode to Joy lyrics & Magic Chords copy
    const odeLyrics = getPracticeSongById('ode-to-joy')!
      .notes.map((n) => n.lyric)
      .join(' ');
    expect(odeLyrics).toContain('band- mates');
    expect(getPracticeLessonById('magicChords').completionMessage).toBe(
      'All 4 Bandmates lit up! You unlocked the Magic Chords!'
    );
  });

  it('folds MIDI notes to C4-C5, assigns fingers 1..5, and parses Quick Notes text with rests and lyrics', () => {
    expect(foldMidiToPracticeRange(48)).toBe(60); // C3 -> C4
    expect(foldMidiToPracticeRange(72)).toBe(72); // C5 stays C5
    expect(foldMidiToPracticeRange(84)).toBe(72); // C6 -> C5
    expect(foldMidiToPracticeRange(76)).toBe(64); // E5 -> E4
    expect(foldMidiToPracticeRange(43)).toBe(67); // G2 -> G4

    expect(autoFingerForMidi(60)).toBe(1);
    expect(autoFingerForMidi(62)).toBe(2);
    expect(autoFingerForMidi(64)).toBe(3);
    expect(autoFingerForMidi(65)).toBe(4);
    expect(autoFingerForMidi(67)).toBe(5);
    expect(autoFingerForMidi(72)).toBe(5);

    const parsed = parseNoteTextToSongNotes(
      'C D E C | E F G2 | A0.5 Bb1.5 R1 C5:2 F♯4',
      'One two three four five six sev- eight nine ten elev-'
    );
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.notes).toHaveLength(11);
    expect(parsed.notes.map((n) => n.midiNote)).toEqual([
      60, 62, 64, 60, 64, 65, 67, 69, 70, 72, 66,
    ]);
    expect(parsed.notes[6].durationBeats).toBe(2);
    expect(parsed.notes[7].durationBeats).toBe(0.5);
    expect(parsed.notes[8].durationBeats).toBe(1.5);
    // R1 shifts C5 from beat 10 to beat 11
    expect(parsed.notes[9].startBeat).toBe(11);
    expect(parsed.notes[9].durationBeats).toBe(2);
    expect(parsed.notes[9].lyric).toBe('ten');
    expect(parsed.notes[10].midiNote).toBe(66);
    expect(parsed.totalBeats).toBe(15);

    // Round-trip helper generates valid re-parseable Quick Notes text
    const serialized = songNotesToNoteText(parsed.notes);
    const reparsed = parseNoteTextToSongNotes(serialized);
    expect(reparsed.notes.map((n) => n.midiNote)).toEqual(
      parsed.notes.map((n) => n.midiNote)
    );

    // Unknown tokens warn without throwing
    const withUnknown = parseNoteTextToSongNotes('C ZZZ D');
    expect(withUnknown.notes).toHaveLength(2);
    expect(withUnknown.warnings.length).toBeGreaterThan(0);
  });

  it('parses a synthesized Standard MIDI File (SMF Type 1) skipping drums and extracting top chord notes', () => {
    const pushStr = (arr: number[], str: string) => {
      for (let i = 0; i < str.length; i++) arr.push(str.charCodeAt(i));
    };
    const pushU16 = (arr: number[], v: number) => {
      arr.push((v >> 8) & 0xff, v & 0xff);
    };
    const pushU32 = (arr: number[], v: number) => {
      arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    };
    const pushVlq = (arr: number[], v: number) => {
      let val = v >>> 0;
      const bytes = [val & 0x7f];
      val >>>= 7;
      while (val > 0) {
        bytes.push((val & 0x7f) | 0x80);
        val >>>= 7;
      }
      for (let i = bytes.length - 1; i >= 0; i--) arr.push(bytes[i]);
    };
    const makeTrack = (events: number[]) => {
      const chunk: number[] = [];
      pushStr(chunk, 'MTrk');
      pushU32(chunk, events.length);
      chunk.push(...events);
      return chunk;
    };

    const tpq = 480;
    const titleStr = 'Little Test Tune';
    // Track 0: Title + Tempo 104 BPM (576923 us/quarter = 0x08CD9B)
    const t0: number[] = [];
    pushVlq(t0, 0);
    t0.push(0xff, 0x03, titleStr.length);
    pushStr(t0, titleStr);
    pushVlq(t0, 0);
    t0.push(0xff, 0x51, 0x03, 0x08, 0xcd, 0x9b);
    pushVlq(t0, 0);
    t0.push(0xff, 0x2f, 0x00);

    // Track 1: Channel 9 drums (must be skipped)
    const t1: number[] = [];
    pushVlq(t1, 0);
    t1.push(0x99, 36, 100);
    pushVlq(t1, tpq);
    t1.push(0x89, 36, 0);
    pushVlq(t1, 0);
    t1.push(0xff, 0x2f, 0x00);

    // Track 2: Melody track — chord (C4+E4+G4 at tick 0 -> top G4=67), E5 (76 -> folded 64) at beat 1, C5 (72) at beat 3 (1-beat rest)
    const t2: number[] = [];
    pushVlq(t2, 0);
    t2.push(0x90, 60, 96);
    pushVlq(t2, 0);
    t2.push(0x90, 64, 96);
    pushVlq(t2, 0);
    t2.push(0x90, 67, 96);
    pushVlq(t2, tpq);
    t2.push(0x80, 60, 0);
    pushVlq(t2, 0);
    t2.push(0x80, 64, 0);
    pushVlq(t2, 0);
    t2.push(0x80, 67, 0);
    // Beat 1: E5 (76) for 1 beat
    pushVlq(t2, 0);
    t2.push(0x90, 76, 100);
    pushVlq(t2, tpq);
    t2.push(0x90, 76, 0); // NoteOn vel 0 acts as NoteOff
    // 1-beat rest, then Beat 3: C5 (72) for 2 beats
    pushVlq(t2, tpq);
    t2.push(0x90, 72, 100);
    pushVlq(t2, tpq * 2);
    t2.push(0x80, 72, 0);
    pushVlq(t2, 0);
    t2.push(0xff, 0x2f, 0x00);

    const fileBytes: number[] = [];
    pushStr(fileBytes, 'MThd');
    pushU32(fileBytes, 6);
    pushU16(fileBytes, 1); // Type 1
    pushU16(fileBytes, 3); // 3 tracks
    pushU16(fileBytes, tpq);
    fileBytes.push(...makeTrack(t0), ...makeTrack(t1), ...makeTrack(t2));

    const parsed = parseMidiFileToSongNotes(new Uint8Array(fileBytes).buffer);
    expect(parsed.title).toBe('Little Test Tune');
    expect(parsed.baseBpm).toBe(104);
    expect(parsed.notes).toHaveLength(3);
    expect(parsed.notes[0]).toMatchObject({
      midiNote: 67,
      startBeat: 0,
      durationBeats: 1,
    });
    expect(parsed.notes[1]).toMatchObject({
      midiNote: 64,
      startBeat: 1,
      durationBeats: 1,
    });
    expect(parsed.notes[2]).toMatchObject({
      midiNote: 72,
      startBeat: 3,
      durationBeats: 2,
    });
    expect(parsed.totalBeats).toBe(6);

    // Invalid buffer fails gracefully with warning
    const invalid = parseMidiFileToSongNotes(new Uint8Array([1, 2, 3, 4]).buffer);
    expect(invalid.notes).toHaveLength(0);
    expect(invalid.warnings.length).toBeGreaterThan(0);
  });

  it('round-trips PracticeSong JSON export/import and rejects invalid payloads', () => {
    const sampleSong = getPracticeSongById('twinkle-twinkle')!;
    const exported = exportPracticeSongJson(sampleSong);
    const imported = parsePracticeSongJson(exported);
    expect(imported).not.toBeNull();
    expect(imported?.title).toBe(sampleSong.title);
    expect(imported?.isCustom).toBe(true);
    // Colliding built-in ID receives a fresh custom ID
    expect(imported?.id).not.toBe(sampleSong.id);
    expect(imported?.notes).toHaveLength(sampleSong.notes.length);

    expect(parsePracticeSongJson('not json')).toBeNull();
    expect(parsePracticeSongJson('{"hello":"world"}')).toBeNull();
  });

  it('provides 4 gentle web Keyboard Explorer lessons with zero external hardware plugins or remote server references', () => {
    expect(PRACTICE_LESSONS).toHaveLength(4);
    expect(getPracticeLessonById('rainbowNotes').showTwoBlackKeysLandmark).toBe(
      true
    );
    expect(getPracticeLessonById('magicChords').chords).toHaveLength(3);

    const userCopy = PRACTICE_LESSONS.flatMap((lesson) => [
      lesson.title,
      lesson.shortTitle,
      lesson.subtitle,
      lesson.initialCoachMessage,
      lesson.completionMessage,
      ...(lesson.sequence?.map((s) => s.prompt) ?? []),
      ...(lesson.chords?.map((c) => c.name) ?? []),
    ])
      .join(' ')
      .toLowerCase();
    expect(userCopy).not.toContain('usb');
    expect(userCopy).not.toContain('midi');
    expect(userCopy).not.toContain('bluetooth');
    expect(userCopy).not.toContain('plugin');
    expect(userCopy).not.toContain('server');
    expect(userCopy).not.toContain('localhost');
  });
});

// MARK: - All 6 Producer Missions

describe('Producer Missions Evaluation Engine', () => {
  it('completes Mission 1 (Build Your First Beat) and flags blank reset when backbeat exists', () => {
    const state0 = createInitialProducerState();

    // Starting on Dino Stomp (already has Kick 0+4 & Snare 2+6) asks to reset to blank
    const onStarter = startProducerMission(state0, 'buildFirstBeat', {
      project: dinoStomp(),
      selectedMember: 'synthUnicorn',
      isPlaying: true,
    });
    expect(onStarter.shouldResetToBlank).toBe(true);
    expect(onStarter.recommendedMember).toBe('dinoDrummer');

    let song = createBlankSong();
    let state = startProducerMission(state0, 'buildFirstBeat', {
      project: song,
      selectedMember: 'dinoDrummer',
      isPlaying: false,
    }).state;
    expect(state.currentStepIndex).toBe(0);

    // Step 1: Kick on 0 & 4
    song = { ...song, drumPattern: createDrumPattern({ kick: [0, 4] }) };
    state = evaluateProducerMission(state, {
      project: song,
      selectedMember: 'dinoDrummer',
      isPlaying: false,
    }).state;
    expect(state.completedStepCount).toBe(1);

    // Step 2: Snare on 2 & 6
    song = {
      ...song,
      drumPattern: createDrumPattern({ kick: [0, 4], snare: [2, 6] }),
    };
    state = evaluateProducerMission(state, {
      project: song,
      selectedMember: 'dinoDrummer',
      isPlaying: false,
    }).state;
    expect(state.completedStepCount).toBe(2);

    // Step 3: 2+ hi-hats & playing
    song = {
      ...song,
      drumPattern: createDrumPattern({
        kick: [0, 4],
        snare: [2, 6],
        hihat: [0, 2],
      }),
    };
    const res = evaluateProducerMission(state, {
      project: song,
      selectedMember: 'dinoDrummer',
      isPlaying: true,
    });
    expect(res.justCompletedMission?.id).toBe('buildFirstBeat');
    expect(res.state.isMissionComplete).toBe(true);
    expect(res.state.completedMissionIds).toContain('buildFirstBeat');
  });

  it('completes Mission 2 (Lock In the Bassline) and Mission 3 (Layer a Melody)', () => {
    let song = createBlankSong();
    song = { ...song, drumPattern: createDrumPattern({ kick: [0, 4] }) };
    let state = startProducerMission(
      createInitialProducerState(),
      'lockInBassline',
      { project: song, selectedMember: 'dinoDrummer', isPlaying: false }
    ).state;
    expect(state.completedStepCount).toBe(1);

    state = evaluateProducerMission(state, {
      project: song,
      selectedMember: 'bassBear',
      isPlaying: false,
    }).state;
    expect(state.completedStepCount).toBe(2);

    song = addRecordedLayer(song, 'bassBear', [
      createNoteEvent({ midiNote: 36, startBeat: 0 }),
      createNoteEvent({ midiNote: 41, startBeat: 4 }),
      createNoteEvent({ midiNote: 43, startBeat: 8 }),
    ]);
    const m2Done = evaluateProducerMission(state, {
      project: song,
      selectedMember: 'bassBear',
      isPlaying: false,
    });
    expect(m2Done.justCompletedMission?.id).toBe('lockInBassline');

    // Mission 3: Layer a Melody
    let m3 = startProducerMission(m2Done.state, 'layerMelody', {
      project: song,
      selectedMember: 'dinoDrummer',
      isPlaying: false,
    }).state;
    expect(m3.completedStepCount).toBe(1);

    m3 = evaluateProducerMission(m3, {
      project: song,
      selectedMember: 'synthUnicorn',
      isPlaying: false,
    }).state;
    expect(m3.completedStepCount).toBe(2);

    song = addRecordedLayer(song, 'synthUnicorn', [
      createNoteEvent({ midiNote: 60, startBeat: 0 }),
      createNoteEvent({ midiNote: 64, startBeat: 2 }),
      createNoteEvent({ midiNote: 67, startBeat: 4 }),
    ]);
    const m3Done = evaluateProducerMission(m3, {
      project: song,
      selectedMember: 'synthUnicorn',
      isPlaying: false,
    });
    expect(m3Done.justCompletedMission?.id).toBe('layerMelody');
  });

  it('completes Mission 4 (Mixing Engineer: play -> mute -> unmute -> bpm change)', () => {
    let song = dinoStomp();
    let state = startProducerMission(
      createInitialProducerState(),
      'mixingEngineer',
      { project: song, selectedMember: 'dinoDrummer', isPlaying: true }
    ).state;
    expect(state.completedStepCount).toBe(1);

    song = { ...song, mutedMembers: ['bassBear'] };
    state = handleProducerEvent(
      state,
      { type: 'muteToggled', member: 'bassBear', isNowMuted: true },
      { project: song, selectedMember: 'dinoDrummer', isPlaying: true }
    ).state;
    expect(state.completedStepCount).toBe(2);

    song = { ...song, mutedMembers: [] };
    state = handleProducerEvent(
      state,
      { type: 'muteToggled', member: 'bassBear', isNowMuted: false },
      { project: song, selectedMember: 'dinoDrummer', isPlaying: true }
    ).state;
    expect(state.completedStepCount).toBe(3);

    song = { ...song, bpm: 120 };
    const done = handleProducerEvent(
      state,
      { type: 'bpmChanged', from: 110, to: 120 },
      { project: song, selectedMember: 'dinoDrummer', isPlaying: true }
    );
    expect(done.justCompletedMission?.id).toBe('mixingEngineer');
  });

  it('completes Mission 5 (Sample a Silly Sound) with live (n/3) prompt counter', () => {
    let song: SongProject = {
      ...createBlankSong(),
      synthVoice: 'customSampler',
      customSample: {
        id: 'sample-1',
        name: 'Roar',
        emoji: '🦖',
        filename: 'sample-1.wav',
        rootMidiNote: 60,
        loopEnabled: false,
        durationSec: 0.6,
      },
    };
    let state = startProducerMission(
      createInitialProducerState(),
      'sampleSillySound',
      { project: song, selectedMember: 'synthUnicorn', isPlaying: false }
    ).state;
    expect(state.completedStepCount).toBe(2);
    expect(getProducerPromptText(state)).toContain('(0/3)');

    // Duplicate note doesn't increment count past 1
    for (const midi of [60, 60, 64]) {
      state = handleProducerEvent(
        state,
        {
          type: 'notePlayed',
          member: 'synthUnicorn',
          midiNote: midi,
          synthVoice: 'customSampler',
          hasCustomSample: true,
        },
        { project: song, selectedMember: 'synthUnicorn', isPlaying: false }
      ).state;
    }
    expect(getProducerPromptText(state)).toContain('(2/3)');

    const done = handleProducerEvent(
      state,
      {
        type: 'notePlayed',
        member: 'synthUnicorn',
        midiNote: 67,
        synthVoice: 'customSampler',
        hasCustomSample: true,
      },
      { project: song, selectedMember: 'synthUnicorn', isPlaying: false }
    );
    expect(done.justCompletedMission?.id).toBe('sampleSillySound');
  });

  it('completes Mission 6 (Produce a Hit Song: full band + parrot, both vibes, save)', () => {
    expect(PRODUCER_MISSIONS).toHaveLength(6);
    let song = dinoStomp();
    let state = startProducerMission(
      createInitialProducerState(),
      'produceHitSong',
      { project: song, selectedMember: 'sillyParrot', isPlaying: false }
    ).state;
    expect(state.completedStepCount).toBe(0);

    // Change Parrot FX
    state = handleProducerEvent(
      state,
      { type: 'parrotFxChanged', fx: 'sillyRobot' },
      { project: song, selectedMember: 'sillyParrot', isPlaying: false }
    ).state;
    expect(state.completedStepCount).toBe(1);

    // Switch vibe from showtime -> cozyCraft
    song = { ...song, vibe: 'cozyCraft' };
    state = handleProducerEvent(
      state,
      { type: 'vibeSwitched', from: 'showtime', to: 'cozyCraft' },
      { project: song, selectedMember: 'sillyParrot', isPlaying: false }
    ).state;
    expect(state.completedStepCount).toBe(2);

    // Save song completes Mission 6
    const done = handleProducerEvent(
      state,
      { type: 'songSaved' },
      { project: song, selectedMember: 'sillyParrot', isPlaying: false }
    );
    expect(done.justCompletedMission?.id).toBe('produceHitSong');
    expect(done.state.confettiBurstCount).toBe(1);
  });

  it('uses consistent Record and Record My Sound button copy in Missions 2, 3, and 5', () => {
    const m2Step = getProducerMission('lockInBassline').steps[2];
    expect(m2Step.instruction).toContain('Record');
    expect(m2Step.hint).toContain('Record');
    expect(m2Step.instruction).not.toContain('Rec 4 Bars');
    expect(m2Step.hint).not.toContain('Rec 4 Bars');

    const m3Step = getProducerMission('layerMelody').steps[2];
    expect(m3Step.instruction).toContain('Record');
    expect(m3Step.hint).toContain('Record');
    expect(m3Step.instruction).not.toContain('Rec 4 Bars');
    expect(m3Step.hint).not.toContain('Rec 4 Bars');

    const m5Step = getProducerMission('sampleSillySound').steps[1];
    expect(m5Step.instruction).toContain('Record My Sound');
    expect(m5Step.hint).toContain('Record My Sound');
    expect(m5Step.hint).not.toContain('pink Sample button');
  });
});

// MARK: - Storage Persistence Round-Trip

describe('Studio Storage (IndexedDB with In-Memory Fallback)', () => {
  it('saves, lists, auto-titles, loads, and deletes songs', async () => {
    const storage = createStudioStorage({ forceMemory: true });
    expect(storage.isUsingMemoryFallback).toBe(true);

    const s1 = await storage.saveSong(createBlankSong('showtime'));
    expect(s1.title).toBe('Little Jam #1');

    const s2 = await storage.saveSong({
      ...dinoStomp(),
      title: 'Super Dino Rock',
    });
    expect(s2.title).toBe('Super Dino Rock');

    const listed = await storage.listSongs();
    expect(listed).toHaveLength(2);

    const loaded = await storage.loadSong(s2.id);
    expect(loaded?.title).toBe('Super Dino Rock');
    expect(loaded?.bassNotes).toHaveLength(11);

    await storage.deleteSong(s1.id);
    expect(await storage.loadSong(s1.id)).toBeNull();
    expect(await storage.listSongs()).toHaveLength(1);
  });

  it('round-trips binary audio blobs and My Sounds presets with orphan cleanup', async () => {
    const storage = createStudioStorage({ forceMemory: true });
    const wavBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]);

    await storage.saveAudioBlob('parrot-abc.wav', wavBytes, 'audio/wav');
    const loadedBlob = await storage.loadAudioBlob('parrot-abc.wav');
    expect(loadedBlob).not.toBeNull();
    expect(loadedBlob?.size).toBe(wavBytes.length);

    await storage.deleteAudioBlob('parrot-abc.wav');
    expect(await storage.loadAudioBlob('parrot-abc.wav')).toBeNull();

    const sample: SavedSampleRecord = {
      id: 'samp-1',
      name: '   ',
      emoji: '',
      filename: 'sample-samp-1.wav',
      rawFilename: 'raw-samp-1.wav',
      blobId: 'sample-samp-1.wav',
      rawBlobId: 'raw-samp-1.wav',
      rootMidiNote: 60,
      detectedPitchHz: 261.63,
      loopEnabled: false,
      durationSec: 0.8,
      savedAt: new Date().toISOString(),
    };

    const saved = await storage.saveCustomSamplePreset(sample, wavBytes, wavBytes);
    expect(saved.name).toBe('My Sound');
    expect(saved.emoji).toBe('🎤');

    const renamed = await storage.renameCustomSamplePreset('samp-1', 'Dino Bark', '🦖');
    expect(renamed?.name).toBe('Dino Bark');
    expect(renamed?.emoji).toBe('🦖');

    const looped = await storage.updateCustomSampleLoop('samp-1', true);
    expect(looped?.loopEnabled).toBe(true);

    expect(await storage.listCustomSamplePresets()).toHaveLength(1);
    expect(await storage.loadAudioBlob('sample-samp-1.wav')).not.toBeNull();
    expect(await storage.loadAudioBlob('raw-samp-1.wav')).not.toBeNull();

    await storage.deleteCustomSamplePreset('samp-1');
    expect(await storage.listCustomSamplePresets()).toHaveLength(0);
    expect(await storage.loadAudioBlob('sample-samp-1.wav')).toBeNull();
    expect(await storage.loadAudioBlob('raw-samp-1.wav')).toBeNull();
  });

  it('preserves shared sample audio blobs still referenced by saved songs, autosave draft, or protectedFilenames', async () => {
    const storage = createStudioStorage({ forceMemory: true });
    const wavBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]);

    const makeSample = (id: string): SavedSampleRecord => ({
      id,
      name: `Sample ${id}`,
      emoji: '🦖',
      filename: `sample-${id}.wav`,
      rawFilename: `raw-${id}.wav`,
      blobId: `sample-${id}.wav`,
      rawBlobId: `raw-${id}.wav`,
      rootMidiNote: 60,
      detectedPitchHz: 261.63,
      loopEnabled: false,
      durationSec: 0.5,
      savedAt: new Date().toISOString(),
    });

    // 1. Preset referenced by a saved song -> deleting preset MUST keep both blobs
    const songSample = makeSample('in-song');
    await storage.saveCustomSamplePreset(songSample, wavBytes, wavBytes);
    await storage.saveSong({
      ...createBlankSong('showtime'),
      title: 'Song Using Sample',
      customSample: { ...songSample },
    });
    await storage.deleteCustomSamplePreset(songSample.id);
    expect(await storage.listCustomSamplePresets()).toHaveLength(0);
    expect(await storage.loadAudioBlob(songSample.blobId)).not.toBeNull();
    expect(await storage.loadAudioBlob(songSample.rawBlobId!)).not.toBeNull();

    // 2. Preset referenced by autosave draft -> deleting preset MUST keep blobs
    const draftSample = makeSample('in-draft');
    await storage.saveCustomSamplePreset(draftSample, wavBytes, wavBytes);
    await storage.saveDraftProject({
      ...createBlankSong('showtime'),
      customSample: { ...draftSample },
    });
    await storage.deleteCustomSamplePreset(draftSample.id);
    expect(await storage.loadAudioBlob(draftSample.blobId)).not.toBeNull();
    expect(await storage.loadAudioBlob(draftSample.rawBlobId!)).not.toBeNull();

    // 3. Preset referenced via protectedFilenames -> deleting preset MUST keep blobs
    const activeSample = makeSample('in-active');
    await storage.saveCustomSamplePreset(activeSample, wavBytes, wavBytes);
    await storage.deleteCustomSamplePreset(activeSample.id, [
      activeSample.filename,
      activeSample.rawFilename!,
    ]);
    expect(await storage.loadAudioBlob(activeSample.blobId)).not.toBeNull();
    expect(await storage.loadAudioBlob(activeSample.rawBlobId!)).not.toBeNull();
  });

  it('stores autosave drafts isolated from listSongs(), loadSong(), and deleteSong()', async () => {
    const storage = createStudioStorage({ forceMemory: true });
    const saved = await storage.saveSong({
      ...dinoStomp(),
      title: 'Saved Hit',
    });
    const draft: SongProject = {
      ...createBlankSong('cozyCraft', 92),
      id: 'draft-session-1',
      title: 'Unsaved Noodle',
    };

    const ok = await storage.saveDraftProject(draft);
    expect(ok).toBe(true);

    // listSongs must never contain the autosave draft
    const listed = await storage.listSongs();
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(saved.id);
    expect(await storage.loadSong(AUTOSAVE_DRAFT_KEY)).toBeNull();

    // loadDraftProject returns the exact unsaved draft intact
    const loadedDraft = await storage.loadDraftProject();
    expect(loadedDraft?.id).toBe('draft-session-1');
    expect(loadedDraft?.title).toBe('Unsaved Noodle');
    expect(loadedDraft?.bpm).toBe(92);

    // deleteSong cannot wipe the draft
    await storage.deleteSong(AUTOSAVE_DRAFT_KEY);
    expect(await storage.loadDraftProject()).not.toBeNull();

    // clearDraftProject clears draft without touching saved songs
    await storage.clearDraftProject();
    expect(await storage.loadDraftProject()).toBeNull();
    expect(await storage.listSongs()).toHaveLength(1);
  });

  it('reports getStorageMode() and isPersistentStorageAvailable() truthfully across memory and IndexedDB open outcomes', async () => {
    const memStorage = createStudioStorage({ forceMemory: true });
    expect(memStorage.getStorageMode()).toBe('memory');
    expect(memStorage.isPersistentStorageAvailable()).toBe(false);

    // Simulate IndexedDB open error (e.g. restricted private browsing)
    vi.stubGlobal('indexedDB', {
      open: () => {
        const req: {
          onerror: (() => void) | null;
          onsuccess: (() => void) | null;
          onupgradeneeded: (() => void) | null;
          onblocked: (() => void) | null;
          result: unknown;
        } = {
          onerror: null,
          onsuccess: null,
          onupgradeneeded: null,
          onblocked: null,
          result: null,
        };
        queueMicrotask(() => req.onerror?.());
        return req;
      },
    });
    const failingIdb = createStudioStorage({ dbName: 'failing-test-db' });
    await failingIdb.listSongs();
    expect(failingIdb.getStorageMode()).toBe('memory');
    expect(failingIdb.isPersistentStorageAvailable()).toBe(false);

    // Simulate a working IndexedDB instance with an in-memory objectStore map
    const stores = new Map<string, Map<string, unknown>>([
      ['songs', new Map()],
      ['audioBlobs', new Map()],
      ['customSamples', new Map()],
      ['customPracticeSongs', new Map()],
    ]);
    const mockDb = {
      objectStoreNames: { contains: (name: string) => stores.has(name) },
      createObjectStore: (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map());
      },
      transaction: (storeName: string) => {
        const storeMap = stores.get(storeName)!;
        const tx: { oncomplete: (() => void) | null; onerror: (() => void) | null; objectStore: () => unknown } = {
          oncomplete: null,
          onerror: null,
          objectStore: () => ({
            get: (key: string) => {
              const req: { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
                result: storeMap.get(key),
                onsuccess: null,
                onerror: null,
              };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            getAll: () => {
              const req: { result: unknown[]; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
                result: Array.from(storeMap.values()),
                onsuccess: null,
                onerror: null,
              };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            put: (value: { id: string }) => {
              storeMap.set(value.id, value);
              queueMicrotask(() => tx.oncomplete?.());
            },
            delete: (key: string) => {
              storeMap.delete(key);
              queueMicrotask(() => tx.oncomplete?.());
            },
          }),
        };
        return tx;
      },
    };

    vi.stubGlobal('indexedDB', {
      open: () => {
        const req: {
          onerror: (() => void) | null;
          onsuccess: (() => void) | null;
          onupgradeneeded: (() => void) | null;
          onblocked: (() => void) | null;
          result: unknown;
        } = {
          onerror: null,
          onsuccess: null,
          onupgradeneeded: null,
          onblocked: null,
          result: mockDb,
        };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    });

    const liveIdb = createStudioStorage({ dbName: 'live-test-db' });
    await liveIdb.saveDraftProject({ ...createBlankSong(), id: 'draft-idb', title: 'Draft In IDB' });
    expect(liveIdb.getStorageMode()).toBe('indexeddb');
    expect(liveIdb.isPersistentStorageAvailable()).toBe(true);
    expect(await liveIdb.listSongs()).toHaveLength(0);
    expect((await liveIdb.loadDraftProject())?.id).toBe('draft-idb');

    // Verify custom practice song CRUD on both IndexedDB and in-memory fallback
    const customPracticeSong = {
      ...getPracticeSongById('hot-cross-buns')!,
      id: 'custom-test-1',
      title: 'My Test Tune',
      isCustom: true,
    };
    await liveIdb.saveCustomPracticeSong(customPracticeSong);
    const listedIdb = await liveIdb.listCustomPracticeSongs();
    expect(listedIdb).toHaveLength(1);
    expect(listedIdb[0].title).toBe('My Test Tune');
    expect(listedIdb[0].isCustom).toBe(true);

    await liveIdb.deleteCustomPracticeSong('custom-test-1');
    expect(await liveIdb.listCustomPracticeSongs()).toHaveLength(0);

    await memStorage.saveCustomPracticeSong(customPracticeSong);
    expect(await memStorage.listCustomPracticeSongs()).toHaveLength(1);
    await memStorage.deleteCustomPracticeSong('custom-test-1');
    expect(await memStorage.listCustomPracticeSongs()).toHaveLength(0);
  });

  it('builds a complete AI song prompt and parses fenced/prose AI JSON or Quick Notes cleanly', () => {
    const genericPrompt = buildAiSongPrompt();
    expect(genericPrompt).toContain('[SONG NAME HERE]');
    expect(genericPrompt).toContain('MIDI 60 (C4) through 72 (C5)');

    const namedPrompt = buildAiSongPrompt('Baby Shark');
    expect(namedPrompt).toContain('"Baby Shark"');

    // Fenced JSON wrapped in friendly prose + string note fallback + iOS envelope compatibility
    const aiReply = [
      'Sure thing! Here is your melody:',
      '```json',
      JSON.stringify({
        format: 'little-jam-song-v1',
        song: {
          title: 'Shark Groove',
          emoji: '🦈',
          difficulty: 'starter',
          baseBpm: 108,
          bandMate: 'bassBear',
          notes: [
            { midiNote: 62, startBeat: 0, durationBeats: 1, lyric: 'Ba-' },
            { midiNote: 'E4', startBeat: 1, durationBeats: 1, lyric: 'by' },
            { note: 'G4', startBeat: 2, durationBeats: 0.5, lyric: 'Shark' },
          ],
        },
      }),
      '```',
      'Have fun playing!',
    ].join('\n');

    const parsedJson = parsePracticeSongJson(aiReply);
    expect(parsedJson).not.toBeNull();
    expect(parsedJson!.title).toBe('Shark Groove');
    expect(parsedJson!.notes.map((n) => n.midiNote)).toEqual([62, 64, 67]);
    expect(parsedJson!.notes.map((n) => n.lyric)).toEqual(['Ba-', 'by', 'Shark']);

    const viaSmartPaste = parseImportedSongText(aiReply);
    expect(viaSmartPaste.kind).toBe('json');

    const viaQuickNotes = parseImportedSongText('C D E C | E F G2');
    expect(viaQuickNotes.kind).toBe('quickNotes');
    if (viaQuickNotes.kind === 'quickNotes') {
      expect(viaQuickNotes.notes).toHaveLength(7);
    }

    const brokenJson = parseImportedSongText('{ "title": "Oops", "notes": [ ');
    expect(brokenJson.kind).toBe('error');
  });

  it('preserves 16-step subdivisions in syncDrum8CellInto16, checks both sections in songIsEmpty, and validates all 8 Pro Practice Classics', () => {
    // 1. Editing an 8-step cell must preserve odd 16th-note subdivisions
    const base16 = createDrumPattern16({
      kick: [0, 8],
      hihat: [0, 1, 2, 3, 5, 7, 15],
    });
    const syncedOn = syncDrum8CellInto16(base16, 'snare', 2, true); // 8-step 2 -> 16-step 4
    expect(syncedOn.snare[4]).toBe(true);
    expect(syncedOn.hihat[1]).toBe(true);
    expect(syncedOn.hihat[3]).toBe(true);
    expect(syncedOn.hihat[15]).toBe(true);

    const syncedOff = syncDrum8CellInto16(syncedOn, 'hihat', 0, false); // turns off 0 & 1 only
    expect(syncedOff.hihat[0]).toBe(false);
    expect(syncedOff.hihat[1]).toBe(false);
    expect(syncedOff.hihat[3]).toBe(true);
    expect(syncedOff.hihat[15]).toBe(true);

    // 2. songIsEmpty inspects BOTH Section A and Section B
    const blank = createBlankSong();
    expect(songIsEmpty(blank)).toBe(true);

    // Add a kick in Section A, duplicate to B, switch to B, clear B, switch back to A, clear A
    const withA = {
      ...blank,
      drumPattern: createDrumPattern({ kick: [0] }),
    };
    const withB = duplicateSectionAToB(withA);
    expect(withB.activeSection).toBe('B');
    const backToA = switchSongSection(withB, 'A');
    const clearedAOnly = {
      ...backToA,
      drumPattern: createDrumPattern({}),
      drumPattern16: createDrumPattern16({}),
    };
    // Section A is empty, but Section B still has the kick -> song is NOT empty!
    expect(songIsEmpty(clearedAOnly)).toBe(false);

    // 3. All 8 Pro Classics stay cleanly inside C4..C5 (60..72) with valid rhythms & proPack flag
    expect(PRO_PRACTICE_SONGS).toHaveLength(8);
    for (const song of PRO_PRACTICE_SONGS) {
      expect(song.proPack).toBe(true);
      expect(song.notes.length).toBeGreaterThanOrEqual(24);
      for (const n of song.notes) {
        expect(n.midiNote).toBeGreaterThanOrEqual(60);
        expect(n.midiNote).toBeLessThanOrEqual(72);
        expect(n.durationBeats).toBeGreaterThan(0);
        expect(n.finger).toBeGreaterThanOrEqual(1);
        expect(n.finger).toBeLessThanOrEqual(5);
      }
    }
  });
});
