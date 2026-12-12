import type { Card, CardPack, DailyStat, ImageBlob, ProfileReviewRecord, ProfileId, ReviewState, Settings, StoredDailyStat } from './types';
import { DEFAULT_SHEETS_CSV_URL } from './types';
import { getActiveProfile, isProfileId, PROFILES } from './profile';

const DB_NAME = 'tinycards-db';
const DB_VERSION = 4;

let dbPromise: Promise<IDBDatabase> | null = null;

function cardsStoreName(profile: ProfileId): string {
  return `cards_${profile}`;
}

function packsStoreName(profile: ProfileId): string {
  return `packs_${profile}`;
}

function imagesStoreName(profile: ProfileId): string {
  return `images_${profile}`;
}

export function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = req.result;
        const oldVersion = event.oldVersion;

        // Create profile-specific cards and images stores
        for (const profile of PROFILES) {
          const cStore = cardsStoreName(profile);
          const iStore = imagesStoreName(profile);
          if (!db.objectStoreNames.contains(cStore)) {
            const s = db.createObjectStore(cStore, { keyPath: 'id' });
            s.createIndex('deck', 'deck');
            s.createIndex('dueAt', 'dueAt');
          }
          if (!db.objectStoreNames.contains(iStore)) {
            db.createObjectStore(iStore, { keyPath: 'key' });
          }
        }

        // Legacy stores (for migration)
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
        if (!db.objectStoreNames.contains('reviews')) {
          db.createObjectStore('reviews', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('profileStats')) {
          db.createObjectStore('profileStats', { keyPath: 'key' });
        }

        for (const profile of PROFILES) {
          const pStore = packsStoreName(profile);
          if (!db.objectStoreNames.contains(pStore)) {
            db.createObjectStore(pStore, { keyPath: 'id' });
          }
        }

        // Migration from v2 to v3 (legacy cards/images -> CB store) is handled
        // in ensureMigrated() after the DB opens.
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export function tx<T>(storeName: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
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

function resolveProfile(profile?: ProfileId): ProfileId {
  return isProfileId(profile) ? profile : getActiveProfile();
}

function reviewKey(profile: ProfileId, cardId: string): string {
  return `${profile}::${cardId}`;
}

function statKey(profile: ProfileId, date: string): string {
  return `${profile}::${date}`;
}

function settingsKeyFor(profile: ProfileId): string {
  return `profile:${profile}`;
}

function reviewFromCard(card: Card): ReviewState {
  return {
    strength: card.strength ?? 0,
    reviewCount: card.reviewCount ?? 0,
    correctCount: card.correctCount ?? 0,
    ease: card.ease ?? 2.5,
    intervalDays: card.intervalDays ?? 0,
    reps: card.reps ?? 0,
    dueAt: card.dueAt ?? card.createdAt ?? Date.now(),
    lastReviewedAt: card.lastReviewedAt,
    updatedAt: card.updatedAt ?? Date.now(),
  };
}

function freshReviewFor(card: Card): ReviewState {
  return {
    strength: 0,
    reviewCount: 0,
    correctCount: 0,
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    dueAt: card.createdAt ?? Date.now(),
    lastReviewedAt: undefined,
    updatedAt: card.updatedAt ?? Date.now(),
  };
}

// ---------- One-time migration of legacy (pre-profile) data to "CB" ----------

let migrationPromise: Promise<void> | null = null;

function ensureMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = doMigrate().catch(() => {
      // Migration must never crash the app; fallbacks below still work.
    });
  }
  return migrationPromise;
}

async function doMigrate(): Promise<void> {
  const [rawCards, rawImages, rawReviews, rawStats, rawProfileStats, legacySettings, profileSettingsList] = await Promise.all([
    tx<Card[]>('cards', 'readonly', (s) => s.getAll()),
    tx<ImageBlob[]>('images', 'readonly', (s) => s.getAll()),
    tx<ProfileReviewRecord[]>('reviews', 'readonly', (s) => s.getAll()),
    tx<DailyStat[]>('stats', 'readonly', (s) => s.getAll()),
    tx<StoredDailyStat[]>('profileStats', 'readonly', (s) => s.getAll()),
    tx<Settings | undefined>('settings', 'readonly', (s) => s.get('app')),
    tx<Settings[]>('settings', 'readonly', (s) => s.getAll()),
  ]);

  // Migrate legacy cards to CB profile store
  const cbCardsStore = cardsStoreName('CB');
  if (rawCards.length > 0) {
    await tx(cbCardsStore, 'readwrite', (s) => {
      for (const card of rawCards) s.put(card);
    });
  }

  // Migrate legacy images to CB profile store
  const cbImagesStore = imagesStoreName('CB');
  if (rawImages.length > 0) {
    await tx(cbImagesStore, 'readwrite', (s) => {
      for (const img of rawImages) s.put(img);
    });
  }

  const existingReviewKeys = new Set(rawReviews.map((r) => r.key));
  const reviewRows: ProfileReviewRecord[] = [];
  for (const card of rawCards) {
    const key = reviewKey('CB', card.id);
    if (!existingReviewKeys.has(key)) {
      reviewRows.push({ key, profile: 'CB', cardId: card.id, ...reviewFromCard(card) });
    }
  }
  if (reviewRows.length > 0) {
    await tx('reviews', 'readwrite', (s) => {
      for (const r of reviewRows) s.put(r);
    });
  }

  const existingStatKeys = new Set(rawProfileStats.map((s) => s.key));
  const statRows: StoredDailyStat[] = [];
  for (const st of rawStats) {
    const key = statKey('CB', st.date);
    if (!existingStatKeys.has(key)) {
      statRows.push({ key, profile: 'CB', date: st.date, xp: st.xp ?? 0, reviewed: st.reviewed ?? 0, correct: st.correct ?? 0 });
    }
  }
  if (statRows.length > 0) {
    await tx('profileStats', 'readwrite', (s) => {
      for (const r of statRows) s.put(r);
    });
  }

  const hasCbSettings = profileSettingsList.some((s) => s.key === settingsKeyFor('CB'));
  if (legacySettings && !hasCbSettings) {
    await tx('settings', 'readwrite', (s) =>
      s.put({ ...legacySettings, key: settingsKeyFor('CB'), profileId: 'CB' })
    );
  }
}

// ---------- Cards & per-profile review state ----------

async function getAllReviews(profile: ProfileId): Promise<Map<string, ProfileReviewRecord>> {
  const all = await tx<ProfileReviewRecord[]>('reviews', 'readonly', (s) => s.getAll());
  const map = new Map<string, ProfileReviewRecord>();
  for (const r of all) {
    if (r.profile === profile) map.set(r.cardId, r);
  }
  return map;
}

export async function getReviewStates(profile?: ProfileId): Promise<Map<string, ReviewState>> {
  await ensureMigrated();
  const p = resolveProfile(profile);
  const reviews = await getAllReviews(p);
  const out = new Map<string, ReviewState>();
  for (const [cardId, r] of reviews) {
    out.set(cardId, {
      strength: r.strength ?? 0,
      reviewCount: r.reviewCount ?? 0,
      correctCount: r.correctCount ?? 0,
      ease: r.ease ?? 2.5,
      intervalDays: r.intervalDays ?? 0,
      reps: r.reps ?? 0,
      dueAt: r.dueAt ?? Date.now(),
      lastReviewedAt: r.lastReviewedAt,
      updatedAt: r.updatedAt,
    });
  }
  return out;
}

export async function putReviewStates(
  states: Record<string, ReviewState> | Map<string, ReviewState>,
  profile?: ProfileId
): Promise<void> {
  const p = resolveProfile(profile);
  const entries = states instanceof Map ? [...states.entries()] : Object.entries(states);
  if (entries.length === 0) return;
  const now = Date.now();
  await tx('reviews', 'readwrite', (s) => {
    for (const [cardId, state] of entries) {
      s.put({
        key: reviewKey(p, cardId),
        profile: p,
        cardId,
        strength: state.strength ?? 0,
        reviewCount: state.reviewCount ?? 0,
        correctCount: state.correctCount ?? 0,
        ease: state.ease ?? 2.5,
        intervalDays: state.intervalDays ?? 0,
        reps: state.reps ?? 0,
        dueAt: state.dueAt ?? now,
        lastReviewedAt: state.lastReviewedAt,
        updatedAt: state.updatedAt ?? now,
      });
    }
  });
}

export async function putCard(card: Card, profile?: ProfileId): Promise<void> {
  await putCards([card], profile);
}

export async function putCards(cards: Card[], profile?: ProfileId): Promise<void> {
  if (cards.length === 0) return;
  await ensureMigrated();
  const p = resolveProfile(profile);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([cardsStoreName(p), 'reviews'], 'readwrite');
    const cardStore = t.objectStore(cardsStoreName(p));
    const reviewStore = t.objectStore('reviews');
    for (const card of cards) {
      const review: ProfileReviewRecord = {
        key: reviewKey(p, card.id),
        profile: p,
        cardId: card.id,
        ...reviewFromCard(card),
      };
      reviewStore.put(review);
      const getReq = cardStore.get(card.id);
      getReq.onsuccess = () => {
        const existing = getReq.result as Card | undefined;
        const contentRow: Card = existing
          ? {
              ...existing,
              deck: card.deck,
              tags: card.tags,
              frontText: card.frontText,
              frontImage: card.frontImage,
              backText: card.backText,
              backImage: card.backImage,
              hint: card.hint,
              updatedAt: card.updatedAt ?? Date.now(),
            }
          : { ...card };
        cardStore.put(contentRow);
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function getAllCards(profile?: ProfileId): Promise<Card[]> {
  await ensureMigrated();
  const p = resolveProfile(profile);
  const [rawCards, reviews] = await Promise.all([
    tx<Card[]>(cardsStoreName(p), 'readonly', (s) => s.getAll()),
    getAllReviews(p),
  ]);
  return rawCards.map((c) => {
    const review = reviews.get(c.id);
    if (review) {
      return {
        ...c,
        strength: review.strength ?? 0,
        reviewCount: review.reviewCount ?? 0,
        correctCount: review.correctCount ?? 0,
        ease: review.ease ?? 2.5,
        intervalDays: review.intervalDays ?? 0,
        reps: review.reps ?? 0,
        dueAt: review.dueAt ?? c.dueAt ?? Date.now(),
        lastReviewedAt: review.lastReviewedAt,
      };
    }
    return { ...c, ...freshReviewFor(c) };
  });
}

export async function deleteCard(id: string, profile?: ProfileId): Promise<void> {
  const p = resolveProfile(profile);
  const allReviews = await tx<ProfileReviewRecord[]>('reviews', 'readonly', (s) => s.getAll());
  const doomedKeys = allReviews.filter((r) => r.cardId === id && r.profile === p).map((r) => r.key);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([cardsStoreName(p), 'reviews'], 'readwrite');
    t.objectStore(cardsStoreName(p)).delete(id);
    const rs = t.objectStore('reviews');
    for (const k of doomedKeys) rs.delete(k);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// ---------- Images ----------

export async function putImage(img: ImageBlob, profile?: ProfileId): Promise<IDBValidKey> {
  const p = resolveProfile(profile);
  return tx<IDBValidKey>(imagesStoreName(p), 'readwrite', (s) => s.put(img));
}

export async function getImage(key: string, profile?: ProfileId): Promise<ImageBlob | undefined> {
  const p = resolveProfile(profile);
  return tx<ImageBlob | undefined>(imagesStoreName(p), 'readonly', (s) => s.get(key));
}

export async function getImageBlobs(profile?: ProfileId): Promise<Map<string, Blob>> {
  const p = resolveProfile(profile);
  const all = await tx<ImageBlob[]>(imagesStoreName(p), 'readonly', (s) => s.getAll());
  return new Map(all.map((i) => [i.key, i.blob]));
}

// ---------- Stats (per profile) ----------

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function toDailyStat(row: StoredDailyStat): DailyStat {
  return { date: row.date, xp: row.xp ?? 0, reviewed: row.reviewed ?? 0, correct: row.correct ?? 0 };
}

export async function getDailyStat(date: string, profile?: ProfileId): Promise<DailyStat | undefined> {
  await ensureMigrated();
  const p = resolveProfile(profile);
  const row = await tx<StoredDailyStat | undefined>('profileStats', 'readonly', (s) => s.get(statKey(p, date)));
  return row ? toDailyStat(row) : undefined;
}

export async function bumpDailyStat(
  delta: { xp: number; reviewed: number; correct: number },
  profile?: ProfileId
): Promise<void> {
  const p = resolveProfile(profile);
  const date = todayStr();
  const existing = await getDailyStat(date, p);
  const stat: DailyStat = existing ?? { date, xp: 0, reviewed: 0, correct: 0 };
  stat.xp += delta.xp;
  stat.reviewed += delta.reviewed;
  stat.correct += delta.correct;
  await putDailyStats([stat], p);
}

export async function putDailyStats(stats: DailyStat[], profile?: ProfileId): Promise<void> {
  if (stats.length === 0) return;
  const p = resolveProfile(profile);
  await tx('profileStats', 'readwrite', (s) => {
    for (const st of stats) {
      s.put({ key: statKey(p, st.date), profile: p, date: st.date, xp: st.xp ?? 0, reviewed: st.reviewed ?? 0, correct: st.correct ?? 0 });
    }
  });
  if (p === 'CB') {
    await tx('stats', 'readwrite', (s) => {
      for (const st of stats) s.put({ date: st.date, xp: st.xp ?? 0, reviewed: st.reviewed ?? 0, correct: st.correct ?? 0 });
    });
  }
}

export async function getAllStats(profile?: ProfileId): Promise<DailyStat[]> {
  await ensureMigrated();
  const p = resolveProfile(profile);
  const all = await tx<StoredDailyStat[]>('profileStats', 'readonly', (s) => s.getAll());
  return all
    .filter((r) => r.profile === p)
    .map(toDailyStat)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Settings (per profile) ----------

function defaultSettings(profile: ProfileId): Settings {
  return {
    key: settingsKeyFor(profile),
    profileId: profile,
    sheetsCsvUrl: DEFAULT_SHEETS_CSV_URL,
    scoreSyncUrl: '',
    autoSync: true,
    streak: 0,
    xp: 0,
  };
}

function normalizeSettings(s: Partial<Settings>, profile: ProfileId): Settings {
  const merged: Settings = { ...defaultSettings(profile), ...s, key: settingsKeyFor(profile), profileId: profile };
  if (!merged.sheetsCsvUrl || !merged.sheetsCsvUrl.trim()) {
    merged.sheetsCsvUrl = DEFAULT_SHEETS_CSV_URL;
  }
  return merged;
}

export async function getSettings(profile?: ProfileId): Promise<Settings> {
  await ensureMigrated();
  const p = resolveProfile(profile);
  const stored = await tx<Settings | undefined>('settings', 'readonly', (st) => st.get(settingsKeyFor(p)));
  if (stored) return normalizeSettings(stored, p);
  if (p === 'CB') {
    const legacy = await tx<Settings | undefined>('settings', 'readonly', (st) => st.get('app'));
    if (legacy) return normalizeSettings(legacy, 'CB');
  }
  return defaultSettings(p);
}

export async function saveSettings(s: Settings, profile?: ProfileId): Promise<void> {
  const p = resolveProfile(profile ?? (isProfileId(s.profileId) ? s.profileId : undefined));
  const toStore = normalizeSettings(s, p);
  await tx('settings', 'readwrite', (st) => st.put(toStore));
  if (p === 'CB') {
    await tx('settings', 'readwrite', (st) => st.put({ ...toStore, key: 'app' }));
  }
}

// ---------- Custom card packs (per profile) ----------

function normalizePack(p: CardPack): CardPack {
  return {
    id: p.id,
    name: p.name.trim() || 'Untitled pack',
    cardIds: [...new Set(p.cardIds)],
    createdAt: p.createdAt ?? Date.now(),
    updatedAt: p.updatedAt ?? Date.now(),
  };
}

export async function getAllPacks(profile?: ProfileId): Promise<CardPack[]> {
  await openDb();
  const p = resolveProfile(profile);
  const rows = await tx<CardPack[]>(packsStoreName(p), 'readonly', (s) => s.getAll());
  return rows.map(normalizePack).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getPack(id: string, profile?: ProfileId): Promise<CardPack | undefined> {
  await openDb();
  const p = resolveProfile(profile);
  const row = await tx<CardPack | undefined>(packsStoreName(p), 'readonly', (s) => s.get(id));
  return row ? normalizePack(row) : undefined;
}

export async function putPack(pack: CardPack, profile?: ProfileId): Promise<void> {
  await openDb();
  const p = resolveProfile(profile);
  await tx(packsStoreName(p), 'readwrite', (s) => s.put(normalizePack({ ...pack, updatedAt: Date.now() })));
}

export async function deletePack(id: string, profile?: ProfileId): Promise<void> {
  await openDb();
  const p = resolveProfile(profile);
  await tx(packsStoreName(p), 'readwrite', (s) => s.delete(id));
}

// ---------- Backup ----------

export async function exportBackup(profile?: ProfileId): Promise<string> {
  const p = resolveProfile(profile);
  const [cards, stats, settings] = await Promise.all([getAllCards(p), getAllStats(p), getSettings(p)]);
  const images: { key: string; base64: string; url?: string }[] = [];
  const imgStore = await openDb().then(
    (db) =>
      new Promise<ImageBlob[]>((resolve, reject) => {
        const t = db.transaction(imagesStoreName(p), 'readonly');
        const req = t.objectStore(imagesStoreName(p)).getAll();
        t.oncomplete = () => resolve(req.result as ImageBlob[]);
        t.onerror = () => reject(t.error);
      })
  );
  for (const img of imgStore) {
    const base64 = await blobToBase64(img.blob);
    images.push({ key: img.key, base64, url: img.url });
  }
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), profile: p, cards, stats, settings, images },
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

export async function importBackup(json: string, profile?: ProfileId): Promise<{ cards: number; images: number }> {
  const data = JSON.parse(json);
  if (!data || !Array.isArray(data.cards)) throw new Error('Invalid backup file');
  const p = resolveProfile(profile ?? (isProfileId(data.profile) ? data.profile : undefined));
  await putCards(data.cards, p);
  let imageCount = 0;
  if (Array.isArray(data.images)) {
    for (const img of data.images) {
      await putImage({ key: img.key, blob: base64ToBlob(img.base64), url: img.url, fetchedAt: Date.now() }, p);
      imageCount++;
    }
  }
  if (data.settings) await saveSettings({ ...(await getSettings(p)), ...data.settings, key: settingsKeyFor(p), profileId: p }, p);
  if (Array.isArray(data.stats)) {
    await putDailyStats(data.stats, p);
  }
  return { cards: data.cards.length, images: imageCount };
}
