import type { Card, ProfileId } from './types';
import { getAllCards, putCards, putImage, getSettings, saveSettings } from './db';

export interface SyncResult {
  added: number;
  updated: number;
  total: number;
  imagesCached: number;
  errors: string[];
}

/** Parse a CSV string into rows of columns (handles quotes, embedded commas/newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function splitTags(s: string): string[] {
  return s
    .split(/[;|,]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function looksLikeUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

export function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `img-${(h >>> 0).toString(36)}`;
}

/**
 * Merge CSV rows into local cards non-destructively:
 * - New ids: create with strength 0, reviewCount 0.
 * - Existing ids: update text/images/tags/deck, preserve strength + schedule.
 */
export async function syncFromCsv(
  csvText: string,
  onProgress?: (msg: string) => void,
  profile?: ProfileId
): Promise<SyncResult> {
  const result: SyncResult = { added: 0, updated: 0, total: 0, imagesCached: 0, errors: [] };
  const rows = parseCsv(csvText);
  if (rows.length === 0) throw new Error('The sheet is empty or unreadable');

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const iId = idx('id');
  const iDeck = idx('deck');
  const iTags = idx('tags');
  const iFront = idx('front_text');
  const iFrontImg = idx('front_image');
  const iBack = idx('back_text');
  const iBackImg = idx('back_image');
  const iHint = idx('hint');

  if (iId === -1 || iFront === -1 || iBack === -1) {
    throw new Error('Sheet must have columns: id, deck, tags, front_text, front_image, back_text, back_image, hint');
  }

  const existing = await getAllCards(profile);
  const byId = new Map(existing.map((c) => [c.id, c]));
  const toSave: Card[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const id = (row[iId] || '').trim();
    const frontText = (row[iFront] || '').trim();
    const backText = (row[iBack] || '').trim();
    if (!id || (!frontText && !backText)) continue;
    result.total++;

    const deck = iDeck !== -1 ? (row[iDeck] || '').trim() || 'General' : 'General';
    const tags = iTags !== -1 ? splitTags(row[iTags] || '') : [];
    const frontImage = iFrontImg !== -1 ? (row[iFrontImg] || '').trim() || undefined : undefined;
    const backImage = iBackImg !== -1 ? (row[iBackImg] || '').trim() || undefined : undefined;
    const hint = iHint !== -1 ? (row[iHint] || '').trim() || undefined : undefined;

    const prev = byId.get(id);
    if (prev) {
      // Update content, preserve memory state
      toSave.push({
        ...prev,
        deck,
        tags,
        frontText,
        backText,
        frontImage,
        backImage,
        hint,
        updatedAt: Date.now(),
      });
      result.updated++;
    } else {
      toSave.push({
        id,
        deck,
        tags,
        frontText,
        backText,
        frontImage,
        backImage,
        hint,
        strength: 0,
        reviewCount: 0,
        correctCount: 0,
        ease: 2.5,
        intervalDays: 0,
        reps: 0,
        dueAt: Date.now(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      result.added++;
    }
  }

  await putCards(toSave, profile);
  onProgress?.(`Saved ${toSave.length} cards. Caching images...`);

  // Cache remote images locally for offline use
  const imageUrls = new Set<string>();
  for (const c of toSave) {
    if (c.frontImage && looksLikeUrl(c.frontImage)) imageUrls.add(c.frontImage);
    if (c.backImage && looksLikeUrl(c.backImage)) imageUrls.add(c.backImage);
  }
   let cached = 0;
  for (const url of imageUrls) {
    try {
      const key = hashKey(url);
      const blob = await fetchImageAsBlob(url);
      if (blob) {
        await putImage({ key, blob, url, fetchedAt: Date.now() }, profile);
        cached++;
      }
    } catch {
      result.errors.push(`Could not cache image: ${url}`);
    }
  }
  result.imagesCached = cached;

  const settings = await getSettings(profile);
  await saveSettings({ ...settings, lastSyncAt: Date.now() }, profile);
  return result;
}

async function fetchImageAsBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith('image/') ? blob : null;
  } catch {
    return null;
  }
}

/**
 * Download a sheet CSV, preferring the same-origin Vercel proxy
 * (`/api/sheets?url=...`, see api/sheets.js) which avoids Mobile Safari's
 * redirect/CORS quirks with Google's published-sheet URLs. Falls back to a
 * direct fetch when the proxy is unavailable (e.g. local `vite dev`, where
 * the SPA fallback would otherwise serve index.html).
 */
export async function fetchCsv(url: string): Promise<string> {
  const attempts: string[] = [];

  try {
    const res = await fetch(`/api/sheets?url=${encodeURIComponent(url)}`, { cache: 'no-store' });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && !contentType.includes('text/html')) {
      return res.text();
    }
    attempts.push(`proxy HTTP ${res.status}`);
  } catch (e) {
    attempts.push(`proxy ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not download the sheet (HTTP ${res.status})`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      throw new Error('Could not download the sheet (the server returned HTML instead of CSV)');
    }
    return res.text();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(
      attempts.length > 0 ? `Could not download the sheet (${attempts.join('; ')}; direct: ${message})` : message
    );
  }
}
