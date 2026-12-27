import type { PracticeSong, SavedSampleRecord, SongProject } from './types';

export const STUDIO_DB_NAME = 'little-jam-studio-db';
export const STUDIO_DB_VERSION = 2;
export const AUTOSAVE_DRAFT_KEY = '__autosave_draft__';

const STORE_SONGS = 'songs';
const STORE_AUDIO_BLOBS = 'audioBlobs';
const STORE_CUSTOM_SAMPLES = 'customSamples';
const STORE_CUSTOM_PRACTICE_SONGS = 'customPracticeSongs';

export type StorageMode = 'indexeddb' | 'memory';

interface StoredAudioBlobRecord {
  id: string;
  data: ArrayBuffer;
  mimeType: string;
  updatedAt: string;
}

interface StoredDraftRecord {
  id: typeof AUTOSAVE_DRAFT_KEY;
  project: SongProject;
  updatedAt: string;
}

export type AudioBlobInput = Blob | ArrayBuffer | Uint8Array;

export interface StudioStorage {
  readonly isUsingMemoryFallback: boolean;
  getStorageMode(): StorageMode;
  isPersistentStorageAvailable(): boolean;

  saveSong(project: SongProject): Promise<SongProject>;
  listSongs(): Promise<SongProject[]>;
  loadSong(id: string): Promise<SongProject | null>;
  deleteSong(id: string): Promise<void>;

  saveDraftProject(project: SongProject): Promise<boolean>;
  loadDraftProject(): Promise<SongProject | null>;
  clearDraftProject(): Promise<void>;

  saveAudioBlob(
    id: string,
    audio: AudioBlobInput,
    mimeType?: string
  ): Promise<void>;
  loadAudioBlob(id: string): Promise<Blob | null>;
  deleteAudioBlob(id: string): Promise<void>;

  saveCustomSamplePreset(
    record: SavedSampleRecord,
    audioBlob?: AudioBlobInput,
    rawAudioBlob?: AudioBlobInput
  ): Promise<SavedSampleRecord>;
  listCustomSamplePresets(): Promise<SavedSampleRecord[]>;
  renameCustomSamplePreset(
    id: string,
    name: string,
    emoji?: string
  ): Promise<SavedSampleRecord | null>;
  updateCustomSampleLoop(
    id: string,
    loopEnabled: boolean
  ): Promise<SavedSampleRecord | null>;
  deleteCustomSamplePreset(
    id: string,
    protectedFilenames?: readonly string[]
  ): Promise<void>;

  saveCustomPracticeSong(song: PracticeSong): Promise<PracticeSong>;
  listCustomPracticeSongs(): Promise<PracticeSong[]>;
  deleteCustomPracticeSong(id: string): Promise<void>;
}

async function toArrayBufferAndMime(
  input: AudioBlobInput,
  fallbackMime = 'audio/wav'
): Promise<{ data: ArrayBuffer; mimeType: string }> {
  if (input instanceof ArrayBuffer) {
    return { data: input.slice(0), mimeType: fallbackMime };
  }
  if (input instanceof Uint8Array) {
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    return { data: copy.buffer, mimeType: fallbackMime };
  }
  // Blob (works cleanly in modern browsers & jsdom)
  const mimeType = input.type || fallbackMime;
  if (typeof input.arrayBuffer === 'function') {
    const data = await input.arrayBuffer();
    return { data, mimeType };
  }
  // Fallback via FileReader for older jsdom/Blob implementations
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(input);
  });
  return { data, mimeType };
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function autoSongTitle(
  project: SongProject,
  existingSongs: readonly SongProject[]
): string {
  const trimmed = project.title.trim();
  if (trimmed.length > 0 && trimmed !== 'New Song') {
    return trimmed;
  }
  const prefix = 'Little Jam #';
  const existing = existingSongs.find((s) => s.id === project.id);
  if (existing && existing.title.startsWith(prefix)) {
    return existing.title;
  }
  const used = new Set(existingSongs.map((s) => s.title));
  let num = 1;
  while (used.has(`${prefix}${num}`)) {
    num += 1;
  }
  return `${prefix}${num}`;
}

function sortSongsNewestFirst(songs: SongProject[]): SongProject[] {
  return [...songs].sort((a, b) => {
    if (a.updatedAt === b.updatedAt) {
      return a.id.localeCompare(b.id);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function sortSamplesNewestFirst(
  samples: SavedSampleRecord[]
): SavedSampleRecord[] {
  return [...samples].sort((a, b) => {
    if (a.savedAt === b.savedAt) {
      return a.id.localeCompare(b.id);
    }
    return b.savedAt.localeCompare(a.savedAt);
  });
}

function isStoredDraftRecord(value: unknown): value is StoredDraftRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    (value as { id?: unknown }).id === AUTOSAVE_DRAFT_KEY &&
    'project' in value &&
    typeof (value as { project?: unknown }).project === 'object' &&
    (value as { project?: unknown }).project !== null
  );
}

// MARK: - IndexedDB Backend with Automatic In-Memory Fallback

export interface CreateStorageOptions {
  dbName?: string;
  forceMemory?: boolean;
}

export function createStudioStorage(
  options: CreateStorageOptions = {}
): StudioStorage {
  const dbName = options.dbName ?? STUDIO_DB_NAME;

  // In-memory fallback stores (used in jsdom, private browsing, or restricted iframes)
  const memSongs = new Map<string, SongProject>();
  const memBlobs = new Map<string, StoredAudioBlobRecord>();
  const memSamples = new Map<string, SavedSampleRecord>();
  const memCustomPracticeSongs = new Map<string, PracticeSong>();
  let memDraft: SongProject | null = null;

  let useMemory =
    Boolean(options.forceMemory) || typeof globalThis.indexedDB === 'undefined';
  let dbPromise: Promise<IDBDatabase | null> | null = null;

  async function openDb(): Promise<IDBDatabase | null> {
    if (useMemory) return null;
    if (dbPromise) return dbPromise;

    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = globalThis.indexedDB.open(dbName, STUDIO_DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_SONGS)) {
            db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
            db.createObjectStore(STORE_AUDIO_BLOBS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_CUSTOM_SAMPLES)) {
            db.createObjectStore(STORE_CUSTOM_SAMPLES, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_CUSTOM_PRACTICE_SONGS)) {
            db.createObjectStore(STORE_CUSTOM_PRACTICE_SONGS, { keyPath: 'id' });
          }
        };

        request.onsuccess = () => {
          useMemory = false;
          resolve(request.result);
        };

        request.onerror = () => {
          useMemory = true;
          dbPromise = null;
          resolve(null);
        };

        request.onblocked = () => {
          useMemory = true;
          dbPromise = null;
          resolve(null);
        };
      } catch {
        useMemory = true;
        dbPromise = null;
        resolve(null);
      }
    });

    return dbPromise;
  }

  async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
    const db = await openDb();
    if (!db) return null;
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll<T>(storeName: string): Promise<T[]> {
    const db = await openDb();
    if (!db) return [];
    return new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut<T>(storeName: string, value: T): Promise<void> {
    const db = await openDb();
    if (!db) return;
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(storeName: string, key: string): Promise<void> {
    const db = await openDb();
    if (!db) return;
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const storage: StudioStorage = {
    get isUsingMemoryFallback() {
      return useMemory;
    },

    getStorageMode(): StorageMode {
      return useMemory ? 'memory' : 'indexeddb';
    },

    isPersistentStorageAvailable(): boolean {
      return !useMemory;
    },

    async saveSong(project: SongProject): Promise<SongProject> {
      const existing = await this.listSongs();
      const saved: SongProject = deepClone({
        ...project,
        title: autoSongTitle(project, existing),
        updatedAt: new Date().toISOString(),
      });

      const db = await openDb();
      if (!db) {
        memSongs.set(saved.id, saved);
        return deepClone(saved);
      }

      await idbPut(STORE_SONGS, saved);
      return deepClone(saved);
    },

    async listSongs(): Promise<SongProject[]> {
      const db = await openDb();
      if (!db) {
        return sortSongsNewestFirst(
          Array.from(memSongs.values())
            .filter((s) => s.id !== AUTOSAVE_DRAFT_KEY)
            .map((s) => deepClone(s))
        );
      }
      const rows = await idbGetAll<SongProject | StoredDraftRecord>(STORE_SONGS);
      const songs = rows.filter(
        (row): row is SongProject =>
          Boolean(row) && row.id !== AUTOSAVE_DRAFT_KEY && !isStoredDraftRecord(row)
      );
      return sortSongsNewestFirst(songs);
    },

    async loadSong(id: string): Promise<SongProject | null> {
      if (id === AUTOSAVE_DRAFT_KEY) return null;
      const db = await openDb();
      if (!db) {
        const hit = memSongs.get(id);
        return hit ? deepClone(hit) : null;
      }
      const hit = await idbGet<SongProject | StoredDraftRecord>(STORE_SONGS, id);
      if (!hit || isStoredDraftRecord(hit)) return null;
      return hit;
    },

    async deleteSong(id: string): Promise<void> {
      if (id === AUTOSAVE_DRAFT_KEY) return;
      const db = await openDb();
      if (!db) {
        memSongs.delete(id);
        return;
      }
      await idbDelete(STORE_SONGS, id);
    },

    async saveDraftProject(project: SongProject): Promise<boolean> {
      const snapshot = deepClone(project);
      const db = await openDb();
      if (!db) {
        memDraft = snapshot;
        return true;
      }
      try {
        const record: StoredDraftRecord = {
          id: AUTOSAVE_DRAFT_KEY,
          project: snapshot,
          updatedAt: new Date().toISOString(),
        };
        await idbPut(STORE_SONGS, record);
        return true;
      } catch {
        memDraft = snapshot;
        return false;
      }
    },

    async loadDraftProject(): Promise<SongProject | null> {
      const db = await openDb();
      if (!db) {
        return memDraft ? deepClone(memDraft) : null;
      }
      try {
        const record = await idbGet<StoredDraftRecord | SongProject>(
          STORE_SONGS,
          AUTOSAVE_DRAFT_KEY
        );
        if (!record) {
          return memDraft ? deepClone(memDraft) : null;
        }
        if (isStoredDraftRecord(record)) {
          return deepClone(record.project);
        }
        return null;
      } catch {
        return memDraft ? deepClone(memDraft) : null;
      }
    },

    async clearDraftProject(): Promise<void> {
      memDraft = null;
      const db = await openDb();
      if (!db) return;
      try {
        await idbDelete(STORE_SONGS, AUTOSAVE_DRAFT_KEY);
      } catch {
        // Ignore clear errors gracefully
      }
    },

    async saveAudioBlob(
      id: string,
      audio: AudioBlobInput,
      mimeType = 'audio/wav'
    ): Promise<void> {
      const { data, mimeType: resolvedMime } = await toArrayBufferAndMime(
        audio,
        mimeType
      );
      const record: StoredAudioBlobRecord = {
        id,
        data,
        mimeType: resolvedMime,
        updatedAt: new Date().toISOString(),
      };

      const db = await openDb();
      if (!db) {
        memBlobs.set(id, record);
        return;
      }
      await idbPut(STORE_AUDIO_BLOBS, record);
    },

    async loadAudioBlob(id: string): Promise<Blob | null> {
      const db = await openDb();
      const record = db
        ? await idbGet<StoredAudioBlobRecord>(STORE_AUDIO_BLOBS, id)
        : (memBlobs.get(id) ?? null);
      if (!record) return null;
      return new Blob([record.data], { type: record.mimeType || 'audio/wav' });
    },

    async deleteAudioBlob(id: string): Promise<void> {
      const db = await openDb();
      if (!db) {
        memBlobs.delete(id);
        return;
      }
      await idbDelete(STORE_AUDIO_BLOBS, id);
    },

    async saveCustomSamplePreset(
      record: SavedSampleRecord,
      audioBlob?: AudioBlobInput,
      rawAudioBlob?: AudioBlobInput
    ): Promise<SavedSampleRecord> {
      const trimmedName = record.name.trim();
      const trimmedEmoji = record.emoji.trim();
      const normalized: SavedSampleRecord = deepClone({
        ...record,
        name: trimmedName.length > 0 ? trimmedName : 'My Sound',
        emoji: trimmedEmoji.length > 0 ? trimmedEmoji : '🎤',
        blobId: record.blobId || record.filename,
        rawBlobId: record.rawBlobId ?? record.rawFilename ?? null,
        savedAt: record.savedAt || new Date().toISOString(),
      });

      if (audioBlob) {
        await this.saveAudioBlob(normalized.blobId, audioBlob);
      }
      if (rawAudioBlob && normalized.rawBlobId) {
        await this.saveAudioBlob(normalized.rawBlobId, rawAudioBlob);
      }

      const db = await openDb();
      if (!db) {
        memSamples.set(normalized.id, normalized);
        return deepClone(normalized);
      }
      await idbPut(STORE_CUSTOM_SAMPLES, normalized);
      return deepClone(normalized);
    },

    async listCustomSamplePresets(): Promise<SavedSampleRecord[]> {
      const db = await openDb();
      if (!db) {
        return sortSamplesNewestFirst(
          Array.from(memSamples.values()).map((s) => deepClone(s))
        );
      }
      const rows = await idbGetAll<SavedSampleRecord>(STORE_CUSTOM_SAMPLES);
      return sortSamplesNewestFirst(rows);
    },

    async renameCustomSamplePreset(
      id: string,
      name: string,
      emoji?: string
    ): Promise<SavedSampleRecord | null> {
      const presets = await this.listCustomSamplePresets();
      const found = presets.find((p) => p.id === id);
      if (!found) return null;

      const updated: SavedSampleRecord = {
        ...found,
        name: name.trim() || 'My Sound',
        emoji: emoji?.trim() ? emoji.trim() : found.emoji,
      };
      const db = await openDb();
      if (!db) {
        memSamples.set(id, updated);
        return deepClone(updated);
      }
      await idbPut(STORE_CUSTOM_SAMPLES, updated);
      return deepClone(updated);
    },

    async updateCustomSampleLoop(
      id: string,
      loopEnabled: boolean
    ): Promise<SavedSampleRecord | null> {
      const presets = await this.listCustomSamplePresets();
      const found = presets.find((p) => p.id === id);
      if (!found) return null;

      const updated: SavedSampleRecord = { ...found, loopEnabled };
      const db = await openDb();
      if (!db) {
        memSamples.set(id, updated);
        return deepClone(updated);
      }
      await idbPut(STORE_CUSTOM_SAMPLES, updated);
      return deepClone(updated);
    },

    async deleteCustomSamplePreset(
      id: string,
      protectedFilenames: readonly string[] = []
    ): Promise<void> {
      const presets = await this.listCustomSamplePresets();
      const target = presets.find((p) => p.id === id);
      if (!target) return;

      const db = await openDb();
      if (!db) {
        memSamples.delete(id);
      } else {
        await idbDelete(STORE_CUSTOM_SAMPLES, id);
      }

      const referenced = new Set<string>();
      const markReferenced = (blobKey?: string | null) => {
        if (typeof blobKey === 'string' && blobKey.length > 0) {
          referenced.add(blobKey);
        }
      };

      // 1. All remaining saved sample presets
      for (const preset of presets) {
        if (preset.id === id) continue;
        markReferenced(preset.blobId);
        markReferenced(preset.filename);
        markReferenced(preset.rawBlobId);
        markReferenced(preset.rawFilename);
      }

      // 2. All saved songs
      const savedSongs = await this.listSongs();
      for (const song of savedSongs) {
        markReferenced(song.customSample?.filename);
        markReferenced(song.customSample?.rawFilename);
        for (const clip of song.parrotClips) {
          markReferenced(clip.filename);
        }
      }

      // 3. Isolated autosave draft
      const draft = await this.loadDraftProject();
      if (draft) {
        markReferenced(draft.customSample?.filename);
        markReferenced(draft.customSample?.rawFilename);
        for (const clip of draft.parrotClips) {
          markReferenced(clip.filename);
        }
      }

      // 4. Caller-supplied protected filenames (e.g. currently active unsaved project)
      for (const filename of protectedFilenames) {
        markReferenced(filename);
      }

      if (target.blobId && !referenced.has(target.blobId)) {
        await this.deleteAudioBlob(target.blobId);
      }
      if (
        target.rawBlobId &&
        target.rawBlobId !== target.blobId &&
        !referenced.has(target.rawBlobId)
      ) {
        await this.deleteAudioBlob(target.rawBlobId);
      }
    },

    async saveCustomPracticeSong(song: PracticeSong): Promise<PracticeSong> {
      const normalized: PracticeSong = deepClone({
        ...song,
        id:
          song.id.trim().length > 0
            ? song.id.trim()
            : `custom-song-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: song.title.trim() || 'My Practice Song',
        subtitle: song.subtitle.trim() || 'Custom practice song',
        emoji: song.emoji.trim() || '🎵',
        isCustom: true,
      });

      const db = await openDb();
      if (!db || !db.objectStoreNames.contains(STORE_CUSTOM_PRACTICE_SONGS)) {
        memCustomPracticeSongs.set(normalized.id, normalized);
        return deepClone(normalized);
      }

      await idbPut(STORE_CUSTOM_PRACTICE_SONGS, normalized);
      return deepClone(normalized);
    },

    async listCustomPracticeSongs(): Promise<PracticeSong[]> {
      const db = await openDb();
      if (!db || !db.objectStoreNames.contains(STORE_CUSTOM_PRACTICE_SONGS)) {
        return Array.from(memCustomPracticeSongs.values()).map((s) =>
          deepClone({ ...s, isCustom: true })
        );
      }
      const rows = await idbGetAll<PracticeSong>(STORE_CUSTOM_PRACTICE_SONGS);
      return rows.map((s) => deepClone({ ...s, isCustom: true }));
    },

    async deleteCustomPracticeSong(id: string): Promise<void> {
      memCustomPracticeSongs.delete(id);
      const db = await openDb();
      if (!db || !db.objectStoreNames.contains(STORE_CUSTOM_PRACTICE_SONGS)) {
        return;
      }
      await idbDelete(STORE_CUSTOM_PRACTICE_SONGS, id);
    },
  };

  return storage;
}

// MARK: - Default Shared Singleton Storage Functions

export const defaultStudioStorage: StudioStorage = createStudioStorage();

export const getStorageMode = (): StorageMode =>
  defaultStudioStorage.getStorageMode();

export const isPersistentStorageAvailable = (): boolean =>
  defaultStudioStorage.isPersistentStorageAvailable();

export const saveSong = (project: SongProject) =>
  defaultStudioStorage.saveSong(project);

export const listSongs = () => defaultStudioStorage.listSongs();

export const loadSong = (id: string) => defaultStudioStorage.loadSong(id);

export const deleteSong = (id: string) => defaultStudioStorage.deleteSong(id);

export const saveDraftProject = (project: SongProject) =>
  defaultStudioStorage.saveDraftProject(project);

export const loadDraftProject = () => defaultStudioStorage.loadDraftProject();

export const clearDraftProject = () => defaultStudioStorage.clearDraftProject();

export const saveAudioBlob = (
  id: string,
  audio: AudioBlobInput,
  mimeType?: string
) => defaultStudioStorage.saveAudioBlob(id, audio, mimeType);

export const loadAudioBlob = (id: string) =>
  defaultStudioStorage.loadAudioBlob(id);

export const deleteAudioBlob = (id: string) =>
  defaultStudioStorage.deleteAudioBlob(id);

export const saveCustomSamplePreset = (
  record: SavedSampleRecord,
  audioBlob?: AudioBlobInput,
  rawAudioBlob?: AudioBlobInput
) => defaultStudioStorage.saveCustomSamplePreset(record, audioBlob, rawAudioBlob);

export const listCustomSamplePresets = () =>
  defaultStudioStorage.listCustomSamplePresets();

export const renameCustomSamplePreset = (
  id: string,
  name: string,
  emoji?: string
) => defaultStudioStorage.renameCustomSamplePreset(id, name, emoji);

export const updateCustomSampleLoop = (id: string, loopEnabled: boolean) =>
  defaultStudioStorage.updateCustomSampleLoop(id, loopEnabled);

export const deleteCustomSamplePreset = (
  id: string,
  protectedFilenames?: readonly string[]
) => defaultStudioStorage.deleteCustomSamplePreset(id, protectedFilenames);

export const saveCustomPracticeSong = (song: PracticeSong) =>
  defaultStudioStorage.saveCustomPracticeSong(song);

export const listCustomPracticeSongs = () =>
  defaultStudioStorage.listCustomPracticeSongs();

export const deleteCustomPracticeSong = (id: string) =>
  defaultStudioStorage.deleteCustomPracticeSong(id);
