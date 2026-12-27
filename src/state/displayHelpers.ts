import {
  BEATS_PER_BAR,
  LOOP_BARS,
  TOTAL_LOOP_BEATS,
  notesForMember,
  wrappedBeat,
} from '../core/models';
import type {
  ParrotClipEntry,
  ParrotVoiceFX,
  SongProject,
  SynthVoice,
  TrackLayer,
} from '../core/types';

export const TrackLayerDisplay = {
  emoji(layer: TrackLayer, customSampleEmoji?: string | null): string {
    switch (layer.member) {
      case 'bassBear':
        return '🐻';
      case 'synthUnicorn':
        switch (layer.voice) {
          case 'sparkleKeytar':
            return '✨';
          case 'funkyPiano':
            return '🎹';
          case 'spaceSynth':
            return '🚀';
          case 'kalimbaBell':
            return '🔔';
          case 'customSampler':
            return customSampleEmoji || '🎙️';
        }
        break;
      case 'dinoDrummer':
        return '🦖';
      case 'sillyParrot':
        return '🦜';
    }
    return '🎵';
  },

  shortVoiceName(voice: SynthVoice): string {
    switch (voice) {
      case 'sparkleKeytar':
        return 'Keytar';
      case 'funkyPiano':
        return 'Piano';
      case 'spaceSynth':
        return 'Space';
      case 'kalimbaBell':
        return 'Kalimba';
      case 'customSampler':
        return 'My Sound';
    }
  },

  pillName(layer: TrackLayer): string {
    const replacements: Array<[string, string]> = [
      ['Sparkle Keytar ', 'Keytar '],
      ['Funky Piano ', 'Piano '],
      ['Space Synth ', 'Space '],
      ['Kalimba Bell ', 'Kalimba '],
    ];
    for (const [prefix, short] of replacements) {
      if (layer.name.startsWith(prefix)) {
        return short + layer.name.slice(prefix.length);
      }
    }
    return layer.name;
  },

  noteCount(layer: TrackLayer, project: SongProject): number {
    return notesForMember(project, layer.member).filter(
      (n) => n.layerID === layer.id
    ).length;
  },
};

export const ParrotClipDisplay = {
  slotBeats: 2,
  slotCount: TOTAL_LOOP_BEATS / 2, // 8 half-bar slots

  paletteHexes: [
    '#38BDF8', // Sky Blue
    '#F59E0B', // Sunny Amber
    '#FB7185', // Coral Pink
    '#34D399', // Mint Green
    '#C084FC', // Unicorn Lilac
    '#FACC15', // Lemon Yellow
  ] as const,

  colorHex(index: number): string {
    const safeIdx = Math.max(0, index) % this.paletteHexes.length;
    return this.paletteHexes[safeIdx];
  },

  slotIndex(startBeat: number): number {
    const wrapped = wrappedBeat(startBeat);
    return Math.min(Math.max(Math.floor(wrapped / this.slotBeats), 0), this.slotCount - 1);
  },

  slotName(slot: number): string {
    const bar = Math.floor(slot / 2) + 1;
    return slot % 2 === 0 ? `${bar}` : `${bar}½`;
  },

  shortStartTag(clip: ParrotClipEntry): string {
    const base = `Bar ${this.slotName(this.slotIndex(clip.startBeat))}`;
    return clip.repeatEveryBar ? `${base} 🔁` : base;
  },

  fxShortName(fx: ParrotVoiceFX): string {
    switch (fx) {
      case 'normal':
        return 'Normal';
      case 'squeakyParrot':
        return 'Squeaky';
      case 'sillyRobot':
        return 'Robot';
      case 'giantDino':
        return 'Dino';
    }
  },

  fxColor(fx: ParrotVoiceFX): string {
    switch (fx) {
      case 'normal':
        return '#7DD3FC';
      case 'squeakyParrot':
        return '#FDE047';
      case 'sillyRobot':
        return '#E9D5FF';
      case 'giantDino':
        return '#86EFAC';
    }
  },

  clipBlocks(
    clip: ParrotClipEntry,
    bpm: number
  ): Array<{ start: number; length: number }> {
    const natural =
      clip.durationSec > 0
        ? Math.max(0.5, (clip.durationSec * bpm) / 60)
        : this.slotBeats;
    const length = Math.min(
      clip.isQuickClip ? natural : TOTAL_LOOP_BEATS,
      clip.repeatEveryBar ? BEATS_PER_BAR : TOTAL_LOOP_BEATS
    );

    const starts: number[] = clip.repeatEveryBar
      ? Array.from(
          { length: LOOP_BARS },
          (_, bar) => (clip.startBeat % BEATS_PER_BAR) + bar * BEATS_PER_BAR
        )
      : [wrappedBeat(clip.startBeat)];

    const blocks: Array<{ start: number; length: number }> = [];
    for (const start of starts) {
      const fits = Math.min(length, TOTAL_LOOP_BEATS - start);
      if (fits < length - 0.01) {
        blocks.push({ start, length: fits });
        blocks.push({ start: 0, length: length - fits });
      } else {
        blocks.push({ start, length: fits });
      }
    }
    return blocks;
  },
};
