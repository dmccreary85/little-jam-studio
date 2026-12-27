import { PRACTICE_SONGS } from './practiceSongs';
import type {
  BandMember,
  PracticeSong,
  PracticeSongNote,
  SongDifficulty,
} from './types';

export const PRACTICE_MIDI_MIN = 60; // C4
export const PRACTICE_MIDI_MAX = 72; // C5
export const MAX_IMPORTED_NOTES = 128;

export interface ParsedSongNotesResult {
  notes: PracticeSongNote[];
  totalBeats: number;
  warnings: string[];
}

export interface ParsedMidiSongResult extends ParsedSongNotesResult {
  title?: string;
  baseBpm?: number;
}

export interface QuickNoteExample {
  id: string;
  title: string;
  emoji: string;
  difficulty: SongDifficulty;
  baseBpm: number;
  bandMate: BandMember;
  noteText: string;
  lyricsText: string;
}

export const QUICK_NOTE_EXAMPLES: readonly QuickNoteExample[] = [
  {
    id: 'chopsticks',
    title: 'Chopsticks',
    emoji: '🥢',
    difficulty: 'starter',
    baseBpm: 108,
    bandMate: 'synthUnicorn',
    noteText:
      'F G F G | F G F G | E G E G | E G E G | D B D B | D B D B | C C5:2 | C C5:2',
    lyricsText:
      'Chop sticks, chop sticks, tap and play! Quick step, quick step, bounce a- way! Up high, down low, spin a- round, Land on C with a hap- py sound!',
  },
  {
    id: 'camptown-races',
    title: 'Camptown Races',
    emoji: '🏇',
    difficulty: 'groovy',
    baseBpm: 108,
    bandMate: 'dinoDrummer',
    noteText:
      'G G E G A G E2 | E D2 E D2 | G G E G A G E2 | D E D C2',
    lyricsText:
      'Camp- town la- dies sing this song, Doo- dah! Doo- dah! Camp- town race- track five miles long, Oh, doo- dah day!',
  },
];

const LETTER_TO_SEMITONE: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const VALID_BAND_MEMBERS: ReadonlySet<BandMember> = new Set<BandMember>([
  'dinoDrummer',
  'bassBear',
  'synthUnicorn',
  'sillyParrot',
]);

const VALID_DIFFICULTIES: ReadonlySet<SongDifficulty> = new Set<SongDifficulty>([
  'starter',
  'groovy',
  'superstar',
]);

const BUILTIN_SONG_IDS: ReadonlySet<string> = new Set(
  PRACTICE_SONGS.map((s) => s.id)
);

/**
 * Transposes any MIDI note cleanly by octaves into the C4..C5 (60..72) Practice range.
 * Preserves High C (72, 84, ...) as C5 (72) and low/middle C (48, 60, ...) as C4 (60).
 */
export function foldMidiToPracticeRange(midiNote: number): number {
  if (!Number.isFinite(midiNote)) return PRACTICE_MIDI_MIN;
  let n = Math.round(midiNote);
  while (n < PRACTICE_MIDI_MIN) {
    n += 12;
  }
  while (n > PRACTICE_MIDI_MAX) {
    n -= 12;
  }
  return n;
}

/**
 * Maps a MIDI note cleanly to a comfortable right-hand finger number (1..5) for C4..C5.
 */
export function autoFingerForMidi(midiNote: number): number {
  const n = foldMidiToPracticeRange(midiNote);
  if (n <= 61) return 1; // C4, C#4
  if (n <= 63) return 2; // D4, D#4
  if (n === 64) return 3; // E4
  if (n <= 66) return 4; // F4, F#4
  return 5; // G4..C5
}

function clampDuration(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1.0;
  const quantized = Math.round(raw * 4) / 4;
  return Math.min(4.0, Math.max(0.25, quantized));
}

function computeTotalBeats(notes: readonly PracticeSongNote[]): number {
  let maxEnd = 0;
  for (const n of notes) {
    const end = n.startBeat + n.durationBeats;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd > 0 ? maxEnd + 1.0 : 1.0;
}

function parseDurationString(raw?: string): number | null {
  if (!raw) return null;
  if (raw.includes('/')) {
    const [numStr, denStr] = raw.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
    return null;
  }
  const val = Number(raw);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parses human-readable note text into PracticeSongNote[] inside C4..C5.
 * Examples:
 * - `C D E C | E F G2 | A0.5 Bb1.5 R1`
 * - `C4 D4 E4 C5:2 | F#4:0.5 G4:1.5`
 * Supports `#`/`b`/`♯`/`♭`, optional octaves `3..6`, optional numeric durations `0.25..4`
 * (or `:dur` / `(dur)`), rests `R` / `-`, bar dividers `|`, and optional whitespace-separated lyrics.
 */
export function parseNoteTextToSongNotes(
  noteText: string,
  lyricsText?: string
): ParsedSongNotesResult {
  const warnings: string[] = [];
  const rawTokens = noteText
    .replace(/\|/g, ' | ')
    .replace(/,/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length > 0);

  const lyricWords = (lyricsText ?? '')
    .replace(/\|/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);

  const notes: PracticeSongNote[] = [];
  let beat = 0;
  let lyricIdx = 0;

  for (const token of rawTokens) {
    if (token === '|') continue;

    // Rest token: R, r, -, REST, optionally with duration like R1, R0.5, R:2, -1.5, R(2)
    const restMatch = token.match(
      /^(?:r(?:est)?|-)(?:[:=*]?(\d+(?:\.\d+)?|\.\d+|\d+\/\d+)|\(([^)]+)\))?$/i
    );
    if (restMatch) {
      const durStr = restMatch[1] ?? restMatch[2];
      const parsedDur = parseDurationString(durStr);
      beat += clampDuration(parsedDur ?? 1.0);
      continue;
    }

    // Note token: letter + optional accidental + optional octave (3..6 not before decimal) + optional duration
    const noteMatch = token.match(
      /^([A-Ga-g])([#b♯♭])?(?:([3-6])(?![.\d]))?(?:(?:[:=*]?(\d+(?:\.\d+)?|\.\d+|\d+\/\d+))|\(([^)]+)\))?$/
    );

    if (!noteMatch) {
      warnings.push(`Ignored unknown token "${token}".`);
      continue;
    }

    if (notes.length >= MAX_IMPORTED_NOTES) {
      if (!warnings.some((w) => w.includes(`${MAX_IMPORTED_NOTES} notes`))) {
        warnings.push(
          `Song trimmed to ${MAX_IMPORTED_NOTES} notes for Song Coach.`
        );
      }
      break;
    }

    const letter = noteMatch[1].toUpperCase();
    const accidental = noteMatch[2] ?? '';
    const octaveStr = noteMatch[3];
    const durStr = noteMatch[4] ?? noteMatch[5];

    let semitone = LETTER_TO_SEMITONE[letter];
    if (accidental === '#' || accidental === '♯') {
      semitone += 1;
    } else if (accidental === 'b' || accidental === '♭') {
      semitone -= 1;
    }

    const octave = octaveStr ? Number.parseInt(octaveStr, 10) : 4;
    const rawMidi = (octave + 1) * 12 + semitone;
    const foldedMidi = foldMidiToPracticeRange(rawMidi);
    const parsedDur = parseDurationString(durStr);
    const durationBeats = clampDuration(parsedDur ?? 1.0);

    const lyric = lyricIdx < lyricWords.length ? lyricWords[lyricIdx] : '';
    lyricIdx += 1;

    notes.push({
      id: notes.length,
      midiNote: foldedMidi,
      startBeat: Math.round(beat * 4) / 4,
      durationBeats,
      lyric,
      finger: autoFingerForMidi(foldedMidi),
    });

    beat += durationBeats;
  }

  return {
    notes,
    totalBeats: computeTotalBeats(notes),
    warnings,
  };
}

/** Formats an array of PracticeSongNote back into clean Quick Notes text for editing. */
export function songNotesToNoteText(notes: readonly PracticeSongNote[]): string {
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const tokens: string[] = [];
  let cursor = 0;

  for (const note of notes) {
    const gap = Math.round((note.startBeat - cursor) * 4) / 4;
    if (gap >= 0.25) {
      tokens.push(gap === 1 ? 'R' : `R${gap}`);
    }
    const folded = foldMidiToPracticeRange(note.midiNote);
    const pc = folded % 12;
    const baseName = folded === 72 ? 'C5' : NAMES[pc];
    const dur = clampDuration(note.durationBeats);

    if (dur === 1) {
      tokens.push(baseName);
    } else if (baseName === 'C5') {
      tokens.push(`C5:${dur}`);
    } else if (dur === 3 || dur === 4) {
      tokens.push(`${baseName}:${dur}`);
    } else {
      tokens.push(`${baseName}${dur}`);
    }

    cursor = note.startBeat + dur;
  }

  return tokens.join(' ');
}

export function songNotesToLyricsText(
  notes: readonly PracticeSongNote[]
): string {
  const words = notes.map((n) => n.lyric.trim());
  if (!words.some((w) => w.length > 0)) return '';
  return words.join(' ').trim();
}

// MARK: - Pure Zero-Dependency Standard MIDI File (SMF Type 0 / 1) Parser

interface RawMidiNote {
  midi: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

interface ParsedMidiTrack {
  name: string;
  notes: RawMidiNote[];
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(view.getUint8(i));
  }
  return out;
}

function decodeMetaText(bytes: Uint8Array): string {
  try {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    }
  } catch {
    // Fall back to basic char decoding
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 32 && bytes[i] <= 126) {
      out += String.fromCharCode(bytes[i]);
    }
  }
  return out.trim();
}

function readVarLen(
  bytes: Uint8Array,
  startOffset: number,
  endOffset: number
): { value: number; nextOffset: number } | null {
  let value = 0;
  let pos = startOffset;
  for (let i = 0; i < 4; i++) {
    if (pos >= endOffset) return null;
    const b = bytes[pos++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      return { value, nextOffset: pos };
    }
  }
  return { value, nextOffset: pos };
}

function scoreMelodyTrack(track: ParsedMidiTrack): number {
  if (track.notes.length === 0) return -1000;
  let score = Math.min(track.notes.length, 64);

  const lower = track.name.toLowerCase();
  if (/(melody|lead|vocal|voice|piano|flute|right|rh|tune|main)/.test(lower)) {
    score += 60;
  }
  if (/(bass|left|lh|chord|pad|accomp|drum|perc)/.test(lower)) {
    score -= 25;
  }

  let sumMidi = 0;
  const onsetCounts = new Map<number, number>();
  for (const n of track.notes) {
    sumMidi += n.midi;
    const bucket = Math.round(n.startTick / 16);
    onsetCounts.set(bucket, (onsetCounts.get(bucket) ?? 0) + 1);
  }
  const avgMidi = sumMidi / track.notes.length;
  // Prefer treble melody register (roughly C4..C6 -> MIDI 60..84)
  if (avgMidi >= 58 && avgMidi <= 88) {
    score += 30 + (avgMidi - 58) * 0.5;
  } else if (avgMidi < 48) {
    score -= 30;
  }

  // Prefer more monophonic lines over dense chordal pads
  let multiOnsets = 0;
  for (const count of onsetCounts.values()) {
    if (count > 1) multiOnsets += 1;
  }
  const chordRatio = onsetCounts.size > 0 ? multiOnsets / onsetCounts.size : 0;
  score -= chordRatio * 20;

  return score;
}

/**
 * Parses a Standard MIDI File (SMF Type 0 or Type 1 `.mid`) ArrayBuffer into
 * monophonic C4..C5 PracticeSongNotes suitable for Song Coach.
 */
export function parseMidiFileToSongNotes(
  buffer: ArrayBuffer
): ParsedMidiSongResult {
  const warnings: string[] = [];
  if (!buffer || buffer.byteLength < 14) {
    return {
      notes: [],
      totalBeats: 1.0,
      warnings: ['This file is too short to be a valid MIDI file.'],
    };
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  const headerTag = readAscii(view, 0, 4);
  if (headerTag !== 'MThd') {
    return {
      notes: [],
      totalBeats: 1.0,
      warnings: ['File does not start with a Standard MIDI (MThd) header.'],
    };
  }

  const headerLength = view.getUint32(4, false);
  if (headerLength < 6 || 8 + headerLength > buffer.byteLength) {
    return {
      notes: [],
      totalBeats: 1.0,
      warnings: ['MIDI header is incomplete or corrupted.'],
    };
  }

  const division = view.getUint16(12, false);
  let ticksPerQuarter = 480;
  if ((division & 0x8000) !== 0) {
    warnings.push('SMPTE MIDI timing detected; using approximate beat timing.');
    ticksPerQuarter = 480;
  } else if (division > 0) {
    ticksPerQuarter = division;
  }

  let offset = 8 + headerLength;
  const tracks: ParsedMidiTrack[] = [];
  let detectedTitle: string | undefined;
  let detectedBpm: number | undefined;

  while (offset + 8 <= buffer.byteLength) {
    const chunkTag = readAscii(view, offset, 4);
    const chunkLen = view.getUint32(offset + 4, false);
    const chunkStart = offset + 8;
    const chunkEnd = Math.min(buffer.byteLength, chunkStart + chunkLen);
    offset = chunkStart + chunkLen;

    if (chunkTag !== 'MTrk') {
      continue;
    }

    let pos = chunkStart;
    let absTick = 0;
    let runningStatus = 0;
    let trackName = '';
    const activeNotes = new Map<string, { startTick: number; velocity: number }>();
    const trackNotes: RawMidiNote[] = [];

    while (pos < chunkEnd) {
      const vlq = readVarLen(bytes, pos, chunkEnd);
      if (!vlq) break;
      absTick += vlq.value;
      pos = vlq.nextOffset;
      if (pos >= chunkEnd) break;

      let status = bytes[pos];
      if (status >= 0x80) {
        pos += 1;
        if (status < 0xf0) {
          runningStatus = status;
        } else {
          runningStatus = 0;
        }
      } else {
        if (runningStatus === 0) break;
        status = runningStatus;
      }

      if (status === 0xff) {
        // Meta event
        if (pos >= chunkEnd) break;
        const metaType = bytes[pos++];
        const lenRes = readVarLen(bytes, pos, chunkEnd);
        if (!lenRes) break;
        const dataStart = lenRes.nextOffset;
        const dataEnd = Math.min(chunkEnd, dataStart + lenRes.value);
        pos = dataEnd;

        if (metaType === 0x03 && dataEnd > dataStart) {
          const decoded = decodeMetaText(bytes.subarray(dataStart, dataEnd));
          if (decoded.length > 0) {
            if (!trackName) trackName = decoded;
            if (!detectedTitle) detectedTitle = decoded;
          }
        } else if (metaType === 0x51 && dataEnd - dataStart === 3) {
          const usPerQuarter =
            (bytes[dataStart] << 16) |
            (bytes[dataStart + 1] << 8) |
            bytes[dataStart + 2];
          if (usPerQuarter > 0 && detectedBpm === undefined) {
            const rawBpm = Math.round(60_000_000 / usPerQuarter);
            detectedBpm = Math.min(130, Math.max(70, rawBpm));
          }
        } else if (metaType === 0x2f) {
          break;
        }
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        // SysEx event
        const lenRes = readVarLen(bytes, pos, chunkEnd);
        if (!lenRes) break;
        pos = Math.min(chunkEnd, lenRes.nextOffset + lenRes.value);
        continue;
      }

      const messageType = status & 0xf0;
      const channel = status & 0x0f;

      if (messageType === 0xc0 || messageType === 0xd0) {
        // 1 data byte
        pos = Math.min(chunkEnd, pos + 1);
        continue;
      }

      if (
        messageType === 0x80 ||
        messageType === 0x90 ||
        messageType === 0xa0 ||
        messageType === 0xb0 ||
        messageType === 0xe0
      ) {
        if (pos + 2 > chunkEnd) break;
        const d1 = bytes[pos++];
        const d2 = bytes[pos++];

        // Skip channel 9 (General MIDI channel 10 percussion/drums)
        if (channel === 9) continue;

        const key = `${channel}:${d1}`;
        if (messageType === 0x90 && d2 > 0) {
          const prev = activeNotes.get(key);
          if (prev) {
            trackNotes.push({
              midi: d1,
              startTick: prev.startTick,
              endTick: Math.max(absTick, prev.startTick + 1),
              velocity: prev.velocity,
            });
          }
          activeNotes.set(key, { startTick: absTick, velocity: d2 });
        } else if (messageType === 0x80 || (messageType === 0x90 && d2 === 0)) {
          const open = activeNotes.get(key);
          if (open) {
            activeNotes.delete(key);
            trackNotes.push({
              midi: d1,
              startTick: open.startTick,
              endTick: Math.max(absTick, open.startTick + 1),
              velocity: open.velocity,
            });
          }
        }
        continue;
      }

      // Unknown realtime/system byte; stop parsing this track cleanly
      break;
    }

    // Close any dangling notes cleanly
    for (const [key, open] of activeNotes.entries()) {
      const midi = Number.parseInt(key.split(':')[1] ?? '60', 10);
      trackNotes.push({
        midi,
        startTick: open.startTick,
        endTick: Math.max(absTick, open.startTick + Math.round(ticksPerQuarter * 0.5)),
        velocity: open.velocity,
      });
    }

    tracks.push({ name: trackName, notes: trackNotes });
  }

  const candidateTracks = tracks.filter((t) => t.notes.length > 0);
  if (candidateTracks.length === 0) {
    return {
      title: detectedTitle,
      baseBpm: detectedBpm,
      notes: [],
      totalBeats: 1.0,
      warnings: [
        'No melodic notes found in this MIDI file (drum tracks are skipped).',
      ],
    };
  }

  candidateTracks.sort((a, b) => scoreMelodyTrack(b) - scoreMelodyTrack(a));
  const bestTrack = candidateTracks[0];
  if (!detectedTitle && bestTrack.name) {
    detectedTitle = bestTrack.name;
  }

  // Sort by startTick ascending, highest pitch first on simultaneous chords
  const sorted = [...bestTrack.notes].sort((a, b) =>
    a.startTick !== b.startTick ? a.startTick - b.startTick : b.midi - a.midi
  );

  const chordToleranceTicks = Math.max(1, Math.round(ticksPerQuarter / 16));
  const monophonic: RawMidiNote[] = [];

  for (const note of sorted) {
    const prev = monophonic[monophonic.length - 1];
    if (prev && Math.abs(note.startTick - prev.startTick) <= chordToleranceTicks) {
      // Chord: keep highest simultaneous note as the melody
      if (note.midi > prev.midi) {
        monophonic[monophonic.length - 1] = note;
      }
      continue;
    }
    monophonic.push(note);
  }

  const firstTick = monophonic[0]?.startTick ?? 0;
  const practiceNotes: PracticeSongNote[] = [];

  for (const raw of monophonic) {
    const startBeatRaw = (raw.startTick - firstTick) / ticksPerQuarter;
    const startBeat = Math.max(0, Math.round(startBeatRaw * 4) / 4);
    const durBeatRaw = (raw.endTick - raw.startTick) / ticksPerQuarter;
    const durationBeats = clampDuration(durBeatRaw);
    const foldedMidi = foldMidiToPracticeRange(raw.midi);

    const prev = practiceNotes[practiceNotes.length - 1];
    if (prev && Math.abs(prev.startBeat - startBeat) < 0.001) {
      if (foldedMidi > prev.midiNote) {
        prev.midiNote = foldedMidi;
        prev.durationBeats = durationBeats;
        prev.finger = autoFingerForMidi(foldedMidi);
      }
      continue;
    }

    if (practiceNotes.length >= MAX_IMPORTED_NOTES) {
      warnings.push(
        `Song trimmed to ${MAX_IMPORTED_NOTES} notes for Song Coach.`
      );
      break;
    }

    practiceNotes.push({
      id: practiceNotes.length,
      midiNote: foldedMidi,
      startBeat,
      durationBeats,
      lyric: '',
      finger: autoFingerForMidi(foldedMidi),
    });
  }

  return {
    title: detectedTitle,
    baseBpm: detectedBpm,
    notes: practiceNotes,
    totalBeats: computeTotalBeats(practiceNotes),
    warnings,
  };
}

// MARK: - Practice Song JSON Export & Import

interface ExportedPracticeSongEnvelope {
  format: 'little-jam-practice-song';
  version: 1;
  song: PracticeSong;
}

export function exportPracticeSongJson(song: PracticeSong): string {
  const payload: ExportedPracticeSongEnvelope = {
    format: 'little-jam-practice-song',
    version: 1,
    song: {
      ...song,
      isCustom: true,
    },
  };
  return JSON.stringify(payload, null, 2);
}

function makeFreshCustomSongId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `custom-song-${Date.now()}-${rand}`;
}

function extractJsonCandidate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Prefer JSON inside a ```json ... ``` or ``` ... ``` fenced block if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const searchSpace = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = searchSpace.indexOf('{');
  const lastBrace = searchSpace.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  return searchSpace.slice(firstBrace, lastBrace + 1);
}

function resolveJsonNoteMidi(rec: Record<string, unknown>): number | null {
  if (typeof rec.midiNote === 'number' && Number.isFinite(rec.midiNote)) {
    return foldMidiToPracticeRange(rec.midiNote);
  }
  const stringCandidate =
    typeof rec.midiNote === 'string'
      ? rec.midiNote
      : typeof rec.note === 'string'
        ? rec.note
        : null;
  if (stringCandidate) {
    const parsed = parseNoteTextToSongNotes(stringCandidate);
    if (parsed.notes.length > 0) {
      return parsed.notes[0].midiNote;
    }
  }
  return null;
}

export function parsePracticeSongJson(raw: string): PracticeSong | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  const candidateJson = extractJsonCandidate(raw);
  if (!candidateJson) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidateJson);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;

  const candidate =
    'song' in parsed &&
    typeof (parsed as { song?: unknown }).song === 'object' &&
    (parsed as { song?: unknown }).song !== null
      ? (parsed as { song: Record<string, unknown> }).song
      : (parsed as Record<string, unknown>);

  const rawTitle =
    typeof candidate.title === 'string' ? candidate.title.trim() : '';
  if (!rawTitle) return null;

  if (!Array.isArray(candidate.notes) || candidate.notes.length === 0) {
    return null;
  }

  const normalizedNotes: PracticeSongNote[] = [];
  for (const item of candidate.notes) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const midiNote = resolveJsonNoteMidi(rec);
    if (midiNote === null) {
      continue;
    }
    if (normalizedNotes.length >= MAX_IMPORTED_NOTES) break;

    const startBeat =
      typeof rec.startBeat === 'number' && Number.isFinite(rec.startBeat)
        ? Math.max(0, Math.round(rec.startBeat * 4) / 4)
        : normalizedNotes.length;
    const durationBeats =
      typeof rec.durationBeats === 'number'
        ? clampDuration(rec.durationBeats)
        : 1.0;
    const lyric = typeof rec.lyric === 'string' ? rec.lyric.trim() : '';
    const finger =
      typeof rec.finger === 'number' &&
      Number.isFinite(rec.finger) &&
      rec.finger >= 1 &&
      rec.finger <= 5
        ? Math.round(rec.finger)
        : autoFingerForMidi(midiNote);

    normalizedNotes.push({
      id: normalizedNotes.length,
      midiNote,
      startBeat,
      durationBeats,
      lyric,
      finger,
    });
  }

  if (normalizedNotes.length === 0) return null;

  normalizedNotes.sort((a, b) => a.startBeat - b.startBeat);
  normalizedNotes.forEach((n, idx) => {
    n.id = idx;
  });

  const rawId = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const id =
    rawId.length > 0 && !BUILTIN_SONG_IDS.has(rawId)
      ? rawId
      : makeFreshCustomSongId();

  const difficulty: SongDifficulty =
    typeof candidate.difficulty === 'string' &&
    VALID_DIFFICULTIES.has(candidate.difficulty as SongDifficulty)
      ? (candidate.difficulty as SongDifficulty)
      : 'starter';

  const bandMate: BandMember =
    typeof candidate.bandMate === 'string' &&
    VALID_BAND_MEMBERS.has(candidate.bandMate as BandMember)
      ? (candidate.bandMate as BandMember)
      : 'synthUnicorn';

  const rawBpm =
    typeof candidate.baseBpm === 'number' && Number.isFinite(candidate.baseBpm)
      ? Math.round(candidate.baseBpm)
      : 96;
  const baseBpm = Math.min(130, Math.max(70, rawBpm));

  const emoji =
    typeof candidate.emoji === 'string' && candidate.emoji.trim().length > 0
      ? candidate.emoji.trim()
      : '🎵';

  const subtitle =
    typeof candidate.subtitle === 'string' && candidate.subtitle.trim().length > 0
      ? candidate.subtitle.trim()
      : 'Custom practice song';

  return {
    id,
    title: rawTitle,
    subtitle,
    emoji,
    difficulty,
    baseBpm,
    bandMate,
    notes: normalizedNotes,
    totalBeats: computeTotalBeats(normalizedNotes),
    isCustom: true,
  };
}

// MARK: - Copyable AI Song Prompt & Smart Paste Importer

/**
 * Generates a ready-to-paste prompt for ChatGPT, Gemini, Claude, or any AI agent
 * to arrange any requested song in Little Jam Studio's exact Song Coach JSON format.
 */
export function buildAiSongPrompt(songRequest?: string): string {
  const cleanRequest = (songRequest ?? '').trim();
  const targetSong =
    cleanRequest.length > 0 ? `"${cleanRequest}"` : '"[SONG NAME HERE]"';

  return [
    `Create a kid-friendly piano melody for ${targetSong} formatted for the Little Jam Studio app (Song Coach).`,
    '',
    'Return ONLY a single valid JSON object matching this exact schema (no extra commentary):',
    '{',
    '  "title": "Song Title",',
    '  "emoji": "🎵",',
    '  "difficulty": "starter",',
    '  "baseBpm": 96,',
    '  "bandMate": "synthUnicorn",',
    '  "notes": [',
    '    { "id": 0, "midiNote": 60, "startBeat": 0, "durationBeats": 1, "lyric": "Twin-", "finger": 1 },',
    '    { "id": 1, "midiNote": 67, "startBeat": 1, "durationBeats": 1, "lyric": "kle", "finger": 5 }',
    '  ]',
    '}',
    '',
    'Rules to make it play great for kids (ages 4 to 8):',
    '1. Playable keyboard range is ONLY MIDI 60 (C4) through 72 (C5):',
    '   C4=60, C#4=61, D4=62, Eb4=63, E4=64, F4=65, F#4=66, G4=67, Ab4=68, A4=69, Bb4=70, B4=71, C5=72.',
    '2. Transpose the melody into C major (or F / G major) so the recognisable tune fits cleanly inside 60..72 using mostly white keys.',
    '3. Single-note melody only (one note at a time; strictly increasing startBeat). Start at startBeat 0.',
    '4. Quantize startBeat and durationBeats to 0.25-beat steps (0.5 = eighth, 1 = quarter, 1.5 = dotted quarter, 2 = half, 4 = whole). Leave a gap in startBeat for musical rests.',
    '5. Keep total length between 16 and 64 notes (hard max 128) covering the main recognisable verse/chorus.',
    '6. Include a short sing-along syllable or word in "lyric" for each note (or "" if instrumental).',
    '7. Right-hand "finger" is 1..5 (1=C4, 2=D4, 3=E4, 4=F4, 5=G4..C5).',
    '8. "difficulty" must be "starter", "groovy", or "superstar"; "bandMate" must be "dinoDrummer", "bassBear", "synthUnicorn", or "sillyParrot"; "baseBpm" between 70 and 130.',
  ].join('\n');
}

export type ImportedPastedSongResult =
  | { kind: 'json'; song: PracticeSong }
  | {
      kind: 'quickNotes';
      notes: PracticeSongNote[];
      totalBeats: number;
      warnings: string[];
    }
  | { kind: 'error'; error: string };

/**
 * Parses pasted output from any AI assistant (raw JSON, ```json fenced JSON,
 * JSON surrounded by prose) or plain Quick Notes shorthand (`C D E C | E F G2`).
 */
export function parseImportedSongText(raw: string): ImportedPastedSongResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      kind: 'error',
      error: 'Paste the JSON or notes from your AI assistant first.',
    };
  }

  const jsonSong = parsePracticeSongJson(trimmed);
  if (jsonSong) {
    return { kind: 'json', song: jsonSong };
  }

  // If it clearly looks like malformed JSON, give a targeted hint instead of trying note shorthand
  if (trimmed.includes('{') && trimmed.includes('"notes"')) {
    return {
      kind: 'error',
      error:
        'That looks like incomplete JSON — make sure you copied the full { ... } reply from your AI.',
    };
  }

  const parsedNotes = parseNoteTextToSongNotes(trimmed);
  if (parsedNotes.notes.length > 0) {
    return {
      kind: 'quickNotes',
      notes: parsedNotes.notes,
      totalBeats: parsedNotes.totalBeats,
      warnings: parsedNotes.warnings,
    };
  }

  return {
    kind: 'error',
    error:
      'Could not find a Little Jam song JSON or note list in that text. Copy the prompt above into your AI and paste its full JSON reply here.',
  };
}
