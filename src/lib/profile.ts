import type { ProfileId } from './types';

export type { ProfileId };

export const PROFILES: ProfileId[] = ['CB', 'Guest'];

const STORAGE_KEY = 'tinydeck.activeProfile';

export function isProfileId(value: unknown): value is ProfileId {
  return value === 'CB' || value === 'Guest';
}

export function getActiveProfile(): ProfileId {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isProfileId(stored) ? stored : 'CB';
  } catch {
    return 'CB';
  }
}

export function setActiveProfile(profile: ProfileId): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, profile);
  } catch {
    // localStorage unavailable (private mode etc.); in-memory state still works
  }
}
