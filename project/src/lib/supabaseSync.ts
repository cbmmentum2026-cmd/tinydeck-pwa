import type { Card, Settings } from './types';
import { getAllCards, putCards, getSettings, saveSettings } from './db';

export const DEFAULT_SUPABASE_URL = 'https://nmjnmuoduxirhtwgmeww.supabase.co';
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_pj0iavvhydtdPV3SS-Dw5w_Rpj6Ynj3';
export const DEFAULT_PROFILE_ID = 'piping-main';

interface ProgressRow {
  user_id: string;
  card_id: string;
  strength: number;
  review_count: number;
  ease_factor: number;
  interval_days: number;
  next_review: string | null;
  updated_at: string;
}

interface StatsRow {
  user_id: string;
  xp: number;
  streak: number;
  last_study_date: string | null;
  sheet_csv_url: string | null;
  updated_at: string;
}

export interface CloudSyncResult {
  cardsSynced: number;
  pulledCsvUrl: string | null;
}

function getConfig(settings: Settings) {
  const url = (settings.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const key = (settings.supabaseKey || DEFAULT_SUPABASE_KEY).trim();
  const profileId = (settings.profileId || DEFAULT_PROFILE_ID).trim() || DEFAULT_PROFILE_ID;
  return { url, key, profileId };
}

function headers(key: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal',
  };
}

function getCardUpdatedAt(card: Card): number {
  const anyCard = card as unknown as { updatedAt?: number | string };
  if (typeof anyCard.updatedAt === 'number') return anyCard.updatedAt;
  if (typeof anyCard.updatedAt === 'string') {
    const parsed = Date.parse(anyCard.updatedAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return card.dueAt || 0;
}

function toMs(isoOrNum: string | number | null | undefined): number {
  if (typeof isoOrNum === 'number') return isoOrNum;
  if (!isoOrNum) return 0;
  const parsed = Date.parse(isoOrNum);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export async function syncProgressWithSupabase(
  overrideSettings?: Settings
): Promise<CloudSyncResult> {
  const currentSettings = overrideSettings ?? (await getSettings());
  const { url, key, profileId } = getConfig(currentSettings);

  if (!url || !key) {
    throw new Error('Missing Supabase URL or key');
  }

  const localCards = await getAllCards();
  const localMap = new Map<string, Card>(localCards.map((c) => [c.id, c]));

  // 1. Fetch remote progress rows for this profile
  const encodedProfile = encodeURIComponent(profileId);
  const progRes = await fetch(
    `${url}/rest/v1/tinydeck_progress?user_id=eq.${encodedProfile}&select=*`,
    { headers: headers(key) }
  );
  if (!progRes.ok) {
    throw new Error(`Supabase progress fetch failed (${progRes.status})`);
  }
  const remoteRows: ProgressRow[] = await progRes.json();
  const remoteMap = new Map<string, ProgressRow>(remoteRows.map((r) => [r.card_id, r]));

  const cardsToSaveLocally: Card[] = [];
  const rowsToPushRemotely: ProgressRow[] = [];

  // Compare local cards vs remote rows by latest updated_at
  for (const localCard of localCards) {
    const localTs = getCardUpdatedAt(localCard);
    const remote = remoteMap.get(localCard.id);
    const remoteTs = remote ? toMs(remote.updated_at) : 0;

    if (!remote || localTs > remoteTs) {
      const anyLocal = localCard as unknown as Record<string, unknown>;
      rowsToPushRemotely.push({
        user_id: profileId,
        card_id: localCard.id,
        strength: localCard.strength ?? 0,
        review_count: Number(anyLocal.reviewCount ?? anyLocal.review_count ?? 0),
        ease_factor: Number(anyLocal.easeFactor ?? anyLocal.ease_factor ?? 2.5),
        interval_days: Number(anyLocal.intervalDays ?? anyLocal.interval_days ?? 0),
        next_review: localCard.dueAt ? new Date(localCard.dueAt).toISOString() : null,
        updated_at: new Date(localTs || Date.now()).toISOString(),
      });
    } else if (remoteTs > localTs) {
      const merged: Card = {
        ...localCard,
        strength: remote.strength,
        dueAt: remote.next_review ? toMs(remote.next_review) : localCard.dueAt,
        updatedAt: remoteTs,
      } as Card;
      cardsToSaveLocally.push(merged);
    }
  }

  // Also capture any remote progress rows for cards not yet in localMap
  for (const remote of remoteRows) {
    if (!localMap.has(remote.card_id)) {
      const remoteTs = toMs(remote.updated_at);
      cardsToSaveLocally.push({
        id: remote.card_id,
        deck: 'Synced Cards',
        tags: [],
        frontText: remote.card_id,
        backText: '',
        strength: remote.strength,
        dueAt: remote.next_review ? toMs(remote.next_review) : Date.now(),
        updatedAt: remoteTs,
      } as Card);
    }
  }

  if (cardsToSaveLocally.length > 0) {
    await putCards(cardsToSaveLocally);
  }

  if (rowsToPushRemotely.length > 0) {
    const pushProgRes = await fetch(
      `${url}/rest/v1/tinydeck_progress?on_conflict=user_id,card_id`,
      {
        method: 'POST',
        headers: headers(key),
        body: JSON.stringify(rowsToPushRemotely),
      }
    );
    if (!pushProgRes.ok) {
      throw new Error(`Supabase progress push failed (${pushProgRes.status})`);
    }
  }

  // 2. Sync tinydeck_stats (xp, streak, last_study_date, sheet_csv_url)
  const statsRes = await fetch(
    `${url}/rest/v1/tinydeck_stats?user_id=eq.${encodedProfile}&select=*`,
    { headers: headers(key) }
  );
  if (!statsRes.ok) {
    throw new Error(`Supabase stats fetch failed (${statsRes.status})`);
  }
  const remoteStatsList: StatsRow[] = await statsRes.json();
  const remoteStats = remoteStatsList[0];

  const anySettings = currentSettings as unknown as Record<string, unknown>;
  const localStatsTs = toMs(
    (anySettings.statsUpdatedAt as number | string | undefined) || currentSettings.lastSyncAt || 0
  );
  const remoteStatsTs = remoteStats ? toMs(remoteStats.updated_at) : 0;

  let nextSettings: Settings = {
    ...currentSettings,
    supabaseUrl: url,
    supabaseKey: key,
    profileId,
  };
  let pulledCsvUrl: string | null = null;

  if (remoteStats && remoteStatsTs > localStatsTs) {
    const mergedCsv = remoteStats.sheet_csv_url || nextSettings.sheetsCsvUrl || '';
    if (mergedCsv && mergedCsv !== nextSettings.sheetsCsvUrl) {
      pulledCsvUrl = mergedCsv;
    }
    nextSettings = {
      ...nextSettings,
      xp: Math.max(nextSettings.xp ?? 0, remoteStats.xp ?? 0),
      streak: remoteStats.streak ?? nextSettings.streak ?? 0,
      lastStudyDate: remoteStats.last_study_date ?? nextSettings.lastStudyDate,
      sheetsCsvUrl: mergedCsv,
      lastCloudSyncAt: Date.now(),
    } as Settings;
    await saveSettings(nextSettings);
  } else {
    const payload: StatsRow = {
      user_id: profileId,
      xp: nextSettings.xp ?? 0,
      streak: nextSettings.streak ?? 0,
      last_study_date: nextSettings.lastStudyDate ?? null,
      sheet_csv_url: nextSettings.sheetsCsvUrl || null,
      updated_at: new Date(localStatsTs || Date.now()).toISOString(),
    };
    const pushStatsRes = await fetch(`${url}/rest/v1/tinydeck_stats?on_conflict=user_id`, {
      method: 'POST',
      headers: headers(key),
      body: JSON.stringify(payload),
    });
    if (!pushStatsRes.ok) {
      throw new Error(`Supabase stats push failed (${pushStatsRes.status})`);
    }
    nextSettings = {
      ...nextSettings,
      lastCloudSyncAt: Date.now(),
    } as Settings;
    await saveSettings(nextSettings);
  }

  return {
    cardsSynced: cardsToSaveLocally.length + rowsToPushRemotely.length,
    pulledCsvUrl,
  };
}