import type { Card, ChallengeType } from './types';

export interface Challenge {
  id: string;
  type: ChallengeType;
  card: Card;
  options: { label: string; image?: string; correct: boolean }[];
  prompt: string;
  promptImage?: string;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildRound(pool: Card[], roundSize = 5): Challenge[] {
  const roundCards = shuffle(pool).slice(0, roundSize);
  const others = pool.filter((c) => !roundCards.includes(c));
  const challenges: Challenge[] = [];

  roundCards.forEach((card, i) => {
    // Rotate challenge types: flip, MC variants, recall, flip...
    const types: ChallengeType[] = ['flip', 'mc-text', 'flip', 'recall'];
    const hasImages = !!(card.frontImage || card.backImage);
    if (hasImages) types[i % types.length] = Math.random() < 0.5 ? 'mc-image-to-name' : 'mc-name-to-image';
    challenges.push(buildChallenge(card, types[i % types.length], others.length >= 2 ? others : pool.filter((c) => c.id !== card.id)));
  });
  return challenges;
}

export function buildChallenge(card: Card, type: ChallengeType, distractorPool: Card[]): Challenge {
  if (type === 'flip' || type === 'recall') {
    return { id: `${card.id}-${type}-${Date.now()}`, type, card, options: [], prompt: card.frontText || card.backText, promptImage: card.frontImage };
  }

  // MC: ask "what does this mean?" front -> back
  if (type === 'mc-image-to-name') {
    const correct = card.backText || 'Image card';
    const distractors = shuffle(distractorPool.map((c) => c.backText).filter((t) => t && t !== correct)).slice(0, 2);
    return {
      id: `${card.id}-i2n-${Date.now()}`,
      type,
      card,
      prompt: 'What is this?',
      promptImage: card.frontImage || card.backImage,
      options: shuffle([{ label: correct, correct: true }, ...distractors.map((d) => ({ label: d, correct: false }))]),
    };
  }

  if (type === 'mc-name-to-image') {
    const correctImg = card.frontImage || card.backImage;
    const withImgs = distractorPool.filter((c) => c.frontImage || c.backImage);
    const distractors = shuffle(withImgs).slice(0, 2).map((c) => c.frontImage || c.backImage!);
    if (!correctImg || distractors.length < 2) {
      return buildChallenge(card, 'mc-text', distractorPool);
    }
    return {
      id: `${card.id}-n2i-${Date.now()}`,
      type,
      card,
      prompt: card.frontText || 'Find the matching image',
      options: shuffle([
        { label: '', image: correctImg, correct: true },
        ...distractors.map((d) => ({ label: '', image: d, correct: false })),
      ]),
    };
  }

  // mc-text
  const correct = card.backText;
  const distractors = shuffle(distractorPool.map((c) => c.backText).filter((t) => t && t !== correct)).slice(0, 2);
  return {
    id: `${card.id}-mct-${Date.now()}`,
    type: 'mc-text',
    card,
    prompt: card.frontText,
    promptImage: card.frontImage,
    options: shuffle([{ label: correct, correct: true }, ...distractors.map((d) => ({ label: d, correct: false }))]),
  };
}
