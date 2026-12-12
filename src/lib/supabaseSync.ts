import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Card, DailyStat, ProfileId, ReviewState, Settings } from './types';
import { DEFAULT_SHEETS_CSV_URL } from './types';
import { getAllCards, getAllStats, putCards, putDailyStats, putReviewStates, getSettings, saveSettings } from './db';
import { getActiveProfile, isProfileId } from './profile';

const FALLBACK_SUPABASE_URL = 'https://nmjnmuoduxirhtwgmeww.supabase.co';
const FALLBACK_SUPABASE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5tam5tdW9kdXhpcmh0d2dtZXd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NDgwNTMsImV4cCI6MjExMjIyNDA1M30.KF_ynX2DJzCdT_yQSs9I8pnT2iCNg6xxPF9MylSqXUU';

function resolveEnv(value: string | undefined, fallback: string): string {
  const v = (value || '').trim();
  return v !== '' ? v : fallback;
}

export const DEFAULT_SUPABASE_URL = resolveEnv(import.meta.env.VITE_SUPABASE_URL, FALLBACK_SUPABASE_URL).replace(/\/+$/, '');
export const DEFAULT_SUPABASE_KEY = resolveEnv(import.meta.env.VITE_SUPABASE_ANON_KEY, FALLBACK_SUPABASE_KEY);
export const DEFAULT_PROFILE_ID: ProfileId = 'CB';

export interface CloudSyncResult {
  cardsSynced: number;
  pulledCsvUrl: string | null;
  profile: ProfileId;
  skipped?: boolean;
  reason?: string;
}

export interface UserProgressRow {
  user_id: string;
  sheets_csv_url: string | null;
  cards_state: unknown;
  stats: unknown;
  xp: number | null;
  streak: number | null;
  last_study_date: string | null;
  updated_at: string | null;
}

export function getSupabaseConfig(): { url: string; key: string } {
  return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

let client: SupabaseClient | null = null;
let clientKey = '';

function getClient(url: string, key: string): SupabaseClient {
  const cacheKey = `${url}|${key}`;
  if (!client || clientKey !== cacheKey) {
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    clientKey = cacheKey;
  }
  return client;
}

// ---------- Normalizing cloud payloads (tolerant of shape variations) ----------

function toNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function toMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && /^-?\d+(\.\d+)?$/.test(value.trim())) return asNumber;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
}

export function normalizeReviewState(raw: unknown): ReviewState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    strength: toNumber(r.strength, 0),
    reviewCount: toNumber(r.reviewCount ?? r.review_count, 0),
    correctCount: toNumber(r.correctCount ?? r.correct_count, 0),
    ease: toNumber(r.ease ?? r.ease_factor ?? r.easeFactor, 2.5),
    intervalDays: toNumber(r.intervalDays ?? r.interval_days, 0),
    reps: toNumber(r.reps, 0),
    dueAt: toMs(r.dueAt ?? r.due_at ?? r.next_review) ?? Date.now(),
    lastReviewedAt: toMs(r.lastReviewedAt ?? r.last_reviewed_at),
    updatedAt: toMs(r.updatedAt ?? r.updated_at),
  };
}

export function normalizeCardsState(raw: unknown): Record<string, ReviewState> {
  const out: Record<string, ReviewState> = {};
  if (!raw || typeof raw !== 'object') return out;

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const r = item as Record<string, unknown>;
      const id = String(r.card_id ?? r.cardId ?? r.id ?? '').trim();
      if (id) out[id] = normalizeReviewState(item);
    }
    return out;
  }

  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.cards)) return normalizeCardsState(obj.cards);
  if (obj.reviews && typeof obj.reviews === 'object' && !Array.isArray(obj.reviews)) {
    return normalizeCardsState(obj.reviews);
  }

  for (const [cardId, value] of Object.entries(obj)) {
    if (value && typeof value === 'object') out[cardId] = normalizeReviewState(value);
  }
  return out;
}

/**
 * Extract the card CONTENT (deck/text/images/hint) stored alongside review
 * states in `cards_state`, so a new device pulls the deck automatically.
 */
export function normalizeCardContents(raw: unknown): Card[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(raw) ? raw : Array.isArray(obj.cards) ? obj.cards : null;
  if (!list) return [];

  const out: Card[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const id = String(c.id ?? c.card_id ?? '').trim();
    const frontText = String(c.frontText ?? c.front_text ?? '').trim();
    const backText = String(c.backText ?? c.back_text ?? '').trim();
    if (!id || (!frontText && !backText)) continue;
    const now = Date.now();
    out.push({
      id,
      deck: String(c.deck ?? '').trim() || 'General',
      tags: Array.isArray(c.tags)
        ? c.tags.map((t) => String(t)).filter(Boolean)
        : String(c.tags ?? '')
            .split(/[;|,]/)
            .map((t) => t.trim())
            .filter(Boolean),
      frontText,
      frontImage: c.frontImage ? String(c.frontImage) : c.front_image ? String(c.front_image) : undefined,
      backText,
      backImage: c.backImage ? String(c.backImage) : c.back_image ? String(c.back_image) : undefined,
      hint: c.hint ? String(c.hint) : undefined,
      strength: 0,
      reviewCount: 0,
      correctCount: 0,
      ease: 2.5,
      intervalDays: 0,
      reps: 0,
      dueAt: now,
      createdAt: toMs(c.createdAt ?? c.created_at) ?? now,
      updatedAt: toMs(c.updatedAt ?? c.updated_at) ?? now,
    });
  }
  return out;
}

export function normalizeStats(raw: unknown): DailyStat[] {
  const out: DailyStat[] = [];
  if (!raw) return out;

  const push = (date: unknown, value: unknown) => {
    const d = typeof date === 'string' ? date.trim() : '';
    if (!d || !value || typeof value !== 'object') return;
    const r = value as Record<string, unknown>;
    out.push({
      date: d,
      xp: toNumber(r.xp, 0),
      reviewed: toNumber(r.reviewed, 0),
      correct: toNumber(r.correct, 0),
    });
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const r = item as Record<string, unknown>;
      push(r.date, item);
    }
    return out;
  }

  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.stats)) return normalizeStats(obj.stats);
    if (Array.isArray(obj.dailyStats)) return normalizeStats(obj.dailyStats);
    for (const [date, value] of Object.entries(obj)) push(date, value);
  }
  return out;
}

// ---------- Non-destructive merge rules ----------

/** Higher reviewCount wins; on a tie, the newer lastReviewedAt wins. */
export function pickWinningReview(a: ReviewState | undefined, b: ReviewState | undefined): ReviewState | undefined {
  if (!a) return b;
  if (!b) return a;
  if (b.reviewCount !== a.reviewCount) return b.reviewCount > a.reviewCount ? b : a;
  return (b.lastReviewedAt ?? 0) >= (a.lastReviewedAt ?? 0) ? b : a;
}

export function mergeReviewStates(
  local: Record<string, ReviewState>,
  remote: Record<string, ReviewState>
): Record<string, ReviewState> {
  const merged: Record<string, ReviewState> = { ...local };
  for (const [cardId, remoteState] of Object.entries(remote)) {
    merged[cardId] = pickWinningReview(merged[cardId], remoteState) ?? remoteState;
  }
  return merged;
}

/** Merge daily stats by date, keeping the higher counts for each date. */
export function mergeDailyStats(local: DailyStat[], remote: DailyStat[]): DailyStat[] {
  const byDate = new Map<string, DailyStat>();
  for (const s of [...local, ...remote]) {
    const prev = byDate.get(s.date);
    byDate.set(s.date, {
      date: s.date,
      xp: Math.max(prev?.xp ?? 0, s.xp ?? 0),
      reviewed: Math.max(prev?.reviewed ?? 0, s.reviewed ?? 0),
      correct: Math.max(prev?.correct ?? 0, s.correct ?? 0),
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function reviewFromCard(card: Card): ReviewState {
  return {
    strength: card.strength ?? 0,
    reviewCount: card.reviewCount ?? 0,
    correctCount: card.correctCount ?? 0,
    ease: card.ease ?? 2.5,
    intervalDays: card.intervalDays ?? 0,
    reps: card.reps ?? 0,
    dueAt: card.dueAt ?? Date.now(),
    lastReviewedAt: card.lastReviewedAt,
    updatedAt: card.updatedAt,
  };
}

function cloudErrorMessage(error: { message: string; code?: string }, action: string): string {
  const msg = error.message || '';
  const isRls =
    /row-level security|permission denied|42501/i.test(msg) ||
    (error.code ?? '') === '42501' ||
    /PGRST\d+/.test(error.code ?? '');
  if (isRls) {
    return `Cloud sync ${action}: the database denied access (row-level security). Check that the anon key has policies on public.user_progress allowing this action.`;
  }
  if (/HTTP 4|HTTP 5|fetch|network/i.test(msg)) {
    return `Cloud sync ${action}: could not reach the cloud (network or service issue). Check your connection and try again.`;
  }
  return `Cloud sync ${action}: ${msg}`;
}

function resolveProfile(arg?: ProfileId | Settings): ProfileId {
  if (isProfileId(arg)) return arg;
  if (arg && typeof arg === 'object' && isProfileId(arg.profileId)) return arg.profileId;
  return getActiveProfile();
}

/**
 * Sync the active profile's progress with `public.user_progress`
 * (one row per user_id: 'CB' / 'Guest').
 *
 * Non-destructive merge: per-card review state keeps the higher reviewCount
 * (newer lastReviewedAt on ties), xp/streak take the higher value, daily
 * stats merge by date with the higher counts. Nothing local or cloud-side is
 * ever wiped. Missing config or being offline simply skips (local IndexedDB
 * keeps working); genuine Supabase errors are thrown with a specific message
 * so the caller can display it.
 */
export async function syncProgressWithSupabase(
  arg?: ProfileId | Settings
): Promise<CloudSyncResult> {
  const profile = resolveProfile(arg);
  const { url, key } = getSupabaseConfig();

  if (!url || !key) {
    return {
      cardsSynced: 0,
      pulledCsvUrl: null,
      profile,
      skipped: true,
      reason: 'Cloud sync is not configured — using local storage.',
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      cardsSynced: 0,
      pulledCsvUrl: null,
      profile,
      skipped: true,
      reason: 'Offline — using local storage.',
    };
  }

  const supabase = getClient(url, key);

  const { data: remoteRow, error } = await supabase
    .from('user_progress')
    .select('*')
    .eq('user_id', profile)
    .maybeSingle<UserProgressRow>();

  if (error) {
    throw new Error(cloudErrorMessage(error, 'could not read your progress'));
  }

  // Pull card content first so a new device gets the deck itself, then read
  // the (now complete) local set for the merge.
  const remoteCards = normalizeCardContents(remoteRow?.cards_state);
  if (remoteCards.length > 0) {
    await putCards(remoteCards, profile);
  }

  const localCards = await getAllCards(profile);
  const localReviews: Record<string, ReviewState> = {};
  for (const c of localCards) localReviews[c.id] = reviewFromCard(c);
  const localStats = await getAllStats(profile);
  const settings = await getSettings(profile);

  const remoteReviews = normalizeCardsState(remoteRow?.cards_state);
  const remoteStats = normalizeStats(remoteRow?.stats);

  const mergedReviews = mergeReviewStates(localReviews, remoteReviews);
  const mergedStats = mergeDailyStats(localStats, remoteStats);

  const xp = Math.max(settings.xp ?? 0, remoteRow?.xp ?? 0);
  const streak = Math.max(settings.streak ?? 0, remoteRow?.streak ?? 0);
  const studyDates = [settings.lastStudyDate, remoteRow?.last_study_date]
    .filter((d): d is string => Boolean(d && String(d).trim()))
    .sort();
  const lastStudyDate = studyDates.length > 0 ? studyDates[studyDates.length - 1] : undefined;

  // Sheet URL: pull the cloud URL only when this device has no custom one yet,
  // so a profile's locally saved URL is never clobbered.
  let pulledCsvUrl: string | null = null;
  let sheetsCsvUrl = settings.sheetsCsvUrl || '';
  const remoteCsvUrl = (remoteRow?.sheets_csv_url || '').trim();
  if (
    remoteCsvUrl &&
    remoteCsvUrl !== sheetsCsvUrl &&
    (!sheetsCsvUrl || sheetsCsvUrl === DEFAULT_SHEETS_CSV_URL)
  ) {
    sheetsCsvUrl = remoteCsvUrl;
    pulledCsvUrl = remoteCsvUrl;
  }

  // Apply the merged state locally (review rows for cards not on this device
  // yet are kept too, so they take effect if the card content arrives later).
  await putReviewStates(mergedReviews, profile);
  await putDailyStats(mergedStats, profile);
  await saveSettings(
    {
      ...settings,
      xp,
      streak,
      lastStudyDate,
      sheetsCsvUrl: sheetsCsvUrl || settings.sheetsCsvUrl,
      lastCloudSyncAt: Date.now(),
      profileId: profile,
    },
    profile
  );

  const payload: UserProgressRow = {
    user_id: profile,
    sheets_csv_url: sheetsCsvUrl || null,
    cards_state: {
      reviews: mergedReviews,
      cards: localCards.map((c) => ({
        id: c.id,
        deck: c.deck,
        tags: c.tags,
        frontText: c.frontText,
        frontImage: c.frontImage ?? null,
        backText: c.backText,
        backImage: c.backImage ?? null,
        hint: c.hint ?? null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    },
    stats: mergedStats,
    xp,
    streak,
    last_study_date: lastStudyDate ?? null,
    updated_at: new Date().toISOString(),
  };

  const { error: upsertError } = await supabase
    .from('user_progress')
    .upsert(payload, { onConflict: 'user_id' });

  if (upsertError) {
    throw new Error(cloudErrorMessage(upsertError, 'could not save your progress'));
  }

  return {
    cardsSynced: Object.keys(mergedReviews).length,
    pulledCsvUrl,
    profile,
  };
}
