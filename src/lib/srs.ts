import type { Card } from './types';
import { MAX_STRENGTH } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Grade a card after a correct (quality 4-5) or incorrect (quality 1-2) answer.
 * Strength maps 0-5; interval uses SM-2 style growth.
 */
export function gradeCard(card: Card, correct: boolean): Card {
  const now = Date.now();
  const next: Card = { ...card, reviewCount: card.reviewCount + 1, lastReviewedAt: now, updatedAt: now };

  if (correct) {
    next.correctCount += 1;
    next.strength = Math.min(MAX_STRENGTH, card.strength + 1);
    next.reps += 1;
    if (next.reps === 1) {
      next.intervalDays = 1;
    } else if (next.reps === 2) {
      next.intervalDays = 3;
    } else {
      next.intervalDays = Math.round(card.intervalDays * card.ease);
    }
    next.ease = Math.min(2.8, card.ease + 0.02);
  } else {
    next.strength = Math.max(0, card.strength - 1);
    next.reps = 0;
    next.intervalDays = 0;
    next.ease = Math.max(1.3, card.ease - 0.2);
  }

  next.dueAt = correct ? now + Math.max(next.intervalDays, 0.02) * DAY_MS : now; // missed cards come right back
  return next;
}

export function isDue(card: Card, now = Date.now()): boolean {
  return card.dueAt <= now;
}

export function masteryLevel(strength: number): 'new' | 'learning' | 'familiar' | 'mastered' {
  if (strength === 0) return 'new';
  if (strength <= 2) return 'learning';
  if (strength <= 4) return 'familiar';
  return 'mastered';
}

export function deckMasteryPct(cards: Card[]): number {
  if (cards.length === 0) return 0;
  return Math.round((cards.reduce((sum, c) => sum + c.strength, 0) / (cards.length * MAX_STRENGTH)) * 100);
}

/** Pick the weakest cards across all decks (lowest strength, oldest due). */
export function pickWeakest(cards: Card[], count: number): Card[] {
  return [...cards].sort((a, b) => a.strength - b.strength || a.dueAt - b.dueAt).slice(0, count);
}
