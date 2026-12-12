export type CardSide = 'front' | 'back';

export interface Card {
  id: string;
  deck: string;
  tags: string[];
  frontText: string;
  frontImage?: string; // URL, blob key, or raw SVG string
  backText: string;
  backImage?: string;
  hint?: string;
  // Memory model
  strength: number; // 0-5
  reviewCount: number;
  correctCount: number;
  ease: number; // SM-2 ease factor
  intervalDays: number;
  reps: number;
  dueAt: number; // epoch ms
  lastReviewedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface DeckInfo {
  name: string;
  tags: string[];
  category: string; // derived: first tag or "General"
}

export interface ImageBlob {
  key: string; // "img-<cardId>-<side>" or hash of URL
  blob: Blob;
  url?: string; // original source URL for cache invalidation
  fetchedAt: number;
}

export interface DailyStat {
  date: string; // YYYY-MM-DD
  xp: number;
  reviewed: number;
  correct: number;
}

export type ProfileId = 'CB' | 'Guest';

export interface ReviewState {
  strength: number;
  reviewCount: number;
  correctCount: number;
  ease: number;
  intervalDays: number;
  reps: number;
  dueAt: number;
  lastReviewedAt?: number;
  updatedAt?: number;
}

export interface ProfileReviewRecord extends ReviewState {
  key: string; // "<profile>::<cardId>"
  profile: ProfileId;
  cardId: string;
}

export interface StoredDailyStat extends DailyStat {
  key: string; // "<profile>::<date>"
  profile: ProfileId;
}

export interface Settings {
  key: string;
  profileId?: ProfileId;
  sheetsCsvUrl: string;
  scoreSyncUrl?: string;
  lastSyncAt?: number;
  lastScoreSyncAt?: number;
  lastCloudSyncAt?: number;
  autoSync: boolean;
  lastStudyDate?: string; // YYYY-MM-DD, for streak
  streak: number;
  xp: number;
}

export const DEFAULT_SHEETS_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSKj3egDKkW_Kr7wcZ61v2T-PcjqYZmbo5_p_4rf4pKuSnwLg8xuK7Rkz6z-vyTBEAJjGaqqSvhnQ9H/pub?gid=0&single=true&output=csv';

export type ChallengeType = 'flip' | 'mc-text' | 'mc-image-to-name' | 'mc-name-to-image' | 'recall';

export type SessionMode = 'short' | 'standard' | 'clear';

export interface CardPack {
  id: string;
  name: string;
  cardIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface StudyResult {
  correct: boolean;
}

export const MAX_STRENGTH = 5;
