import type { Card, DailyStat, ImageBlob, Settings } from './types';

const DB_NAME = 'tinycards-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('cards')) {
          const s = db.createObjectStore('cards', { keyPath: 'id' });
          s.createIndex('deck', 'deck');
          s.createIndex('dueAt', 'dueAt');
        }
        if (!db.objectStoreNames.contains('images')) {
          db.createObjectStore('images', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('stats')) {
          db.createObjectStore('stats', { keyPath: 'date' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(storeName: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const objectStore = t.objectStore(storeName);
        const req = fn(objectStore);
        t.oncomplete = () => resolve((req ? req.result : undefined) as T);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

// ---------- Cards ----------

export async function putCard(card: Card): Promise<void> {
  await tx('cards', 'readwrite', (s) => s.put(card));
}

export async function putCards(cards: Card[]): Promise<void> {
  await openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction('cards', 'readwrite');
        const s = t.objectStore('cards');
        for (const c of cards) s.put(c);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      })
  );
}

export async function getAllCards(): Promise<Card[]> {
  return tx<Card[]>('cards', 'readonly', (s) => s.getAll());
}

export async function deleteCard(id: string): Promise<void> {
  await tx('cards', 'readwrite', (s) => s.delete(id));
}

// ---------- Images ----------

export async function putImage(img: ImageBlob): Promise<IDBValidKey> {
  return tx<IDBValidKey>('images', 'readwrite', (s) => s.put(img));
}

export async function getImage(key: string): Promise<ImageBlob | undefined> {
  return tx<ImageBlob | undefined>('images', 'readonly', (s) => s.get(key));
}

export async function getImageBlobs(): Promise<Map<string, Blob>> {
  const all = await tx<ImageBlob[]>('images', 'readonly', (s) => s.getAll());
  return new Map(all.map((i) => [i.key, i.blob]));
}

// ---------- Stats ----------

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getDailyStat(date: string): Promise<DailyStat | undefined> {
  return tx('stats', 'readonly', (s) => s.get(date));
}

export async function bumpDailyStat(delta: { xp: number; reviewed: number; correct: number }): Promise<void> {
  const date = todayStr();
  const existing = await getDailyStat(date);
  const stat: DailyStat = existing ?? { date, xp: 0, reviewed: 0, correct: 0 };
  stat.xp += delta.xp;
  stat.reviewed += delta.reviewed;
  stat.correct += delta.correct;
  await tx('stats', 'readwrite', (s) => s.put(stat));
}

export async function getAllStats(): Promise<DailyStat[]> {
  return tx('stats', 'readonly', (s) => s.getAll());
}

// ---------- Settings ----------

const DEFAULT_SETTINGS: Settings = {
  key: 'app',
  sheetsCsvUrl: '',
  autoSync: true,
  streak: 0,
  xp: 0,
  supabaseUrl: 'https://nmjnmuoduxirhtwgmeww.supabase.co',
  supabaseKey: 'sb_publishable_pj0iavvhydtdPV3SS-Dw5w_Rpj6Ynj3',
  profileId: 'piping-main',
  lastCloudSyncAt: 0,
};

export async function getSettings(): Promise<Settings> {
  const s = await tx<Settings>('settings', 'readonly', (st) => st.get('app'));
  const merged = s ? { ...DEFAULT_SETTINGS, ...s } : { ...DEFAULT_SETTINGS };
  return {
    ...merged,
    supabaseUrl: merged.supabaseUrl || DEFAULT_SETTINGS.supabaseUrl,
    supabaseKey: merged.supabaseKey || DEFAULT_SETTINGS.supabaseKey,
    profileId: merged.profileId || DEFAULT_SETTINGS.profileId,
  };
}

// ---------- Backup ----------

export async function exportBackup(): Promise<string> {
  const [cards, stats, settings] = await Promise.all([getAllCards(), getAllStats(), getSettings()]);
  const images: { key: string; base64: string; url?: string }[] = [];
  const imgStore = await openDb().then(
    (db) =>
      new Promise<ImageBlob[]>((resolve, reject) => {
        const t = db.transaction('images', 'readonly');
        const req = t.objectStore('images').getAll();
        t.oncomplete = () => resolve(req.result as ImageBlob[]);
        t.onerror = () => reject(t.error);
      })
  );
  for (const img of imgStore) {
    const base64 = await blobToBase64(img.blob);
    images.push({ key: img.key, base64, url: img.url });
  }
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), cards, stats, settings, images },
    null,
    2
  );
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function base64ToBlob(b64: string): Blob {
  const arr = atob(b64.split(',')[1]);
  const bytes = new Uint8Array(arr.length);
  for (let i = 0; i < arr.length; i++) bytes[i] = arr.charCodeAt(i);
  return new Blob([bytes]);
}

export async function importBackup(json: string): Promise<{ cards: number; images: number }> {
  const data = JSON.parse(json);
  if (!data || !Array.isArray(data.cards)) throw new Error('Invalid backup file');
  await putCards(data.cards);
  let imageCount = 0;
  if (Array.isArray(data.images)) {
    for (const img of data.images) {
      await putImage({ key: img.key, blob: base64ToBlob(img.base64), url: img.url, fetchedAt: Date.now() });
      imageCount++;
    }
  }
  if (data.settings) await saveSettings({ ...(await getSettings()), ...data.settings, key: 'app' });
  if (Array.isArray(data.stats)) {
    for (const st of data.stats) await tx('stats', 'readwrite', (s) => s.put(st));
  }
  return { cards: data.cards.length, images: imageCount };
}
