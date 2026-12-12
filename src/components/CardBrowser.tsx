import { useState } from 'react';
import { X, ChevronLeft, ChevronRight, Save, Pencil } from 'lucide-react';
import type { Card, ProfileId } from '@/lib/types';
import { putCard } from '@/lib/db';
import { CardImage } from '@/components/CardImage';

interface Props {
  cards: Card[];
  startIndex?: number;
  profile?: ProfileId;
  onCardSaved: () => void;
  onClose: () => void;
}

export function CardBrowser({ cards, startIndex = 0, profile, onCardSaved, onClose }: Props) {
  const [idx, setIdx] = useState(startIndex);
  const [editing, setEditing] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [hint, setHint] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const card = cards[idx];

  function startEdit() {
    setFront(card.frontText);
    setBack(card.backText);
    setHint(card.hint || '');
    setEditing(true);
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await putCard(
        { ...card, frontText: front.trim(), backText: back.trim(), hint: hint.trim() || undefined, updatedAt: Date.now() },
        profile
      );
      setEditing(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
      onCardSaved();
    } finally {
      setSaving(false);
    }
  }

  function move(delta: number) {
    setEditing(false);
    setIdx((i) => (i + delta + cards.length) % cards.length);
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto">
        <div
          className="sticky top-0 bg-white flex items-center justify-between px-4 pb-2 border-b border-slate-100"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <span className="text-sm font-bold text-slate-500">
            {idx + 1} of {cards.length} · {card.deck}
          </span>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100">
            <X size={22} />
          </button>
        </div>

        {editing ? (
          <div className="p-5 space-y-4">
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Front</label>
              <textarea
                value={front}
                onChange={(e) => setFront(e.target.value)}
                rows={2}
                className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Back</label>
              <textarea
                value={back}
                onChange={(e) => setBack(e.target.value)}
                rows={2}
                className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Hint (optional)</label>
              <input
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={save}
                disabled={saving}
                className="flex-1 bg-brand-500 active:bg-brand-600 disabled:opacity-50 text-white font-bold rounded-2xl py-3 flex items-center justify-center gap-2"
              >
                <Save size={18} /> {saving ? 'Saving...' : 'Save changes'}
              </button>
              <button
                onClick={() => setEditing(false)}
                className="px-5 text-slate-500 font-bold rounded-2xl border-2 border-slate-200 active:bg-slate-50"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-slate-400 text-center">Changes save to this profile and sync to the cloud.</p>
          </div>
        ) : (
          <div className="p-5">
            <div className="rounded-3xl border-2 border-slate-200 bg-slate-50 p-6 flex flex-col items-center text-center gap-3">
              <CardImage src={card.frontImage} className="max-h-40 rounded-xl" profile={profile} />
              <p className="text-xl font-bold text-slate-800">{card.frontText || '(no front text)'}</p>
              <div className="border-t border-slate-200 w-12" />
              <CardImage src={card.backImage} className="max-h-40 rounded-xl" profile={profile} />
              <p className="text-lg text-slate-600">{card.backText || '(no back text)'}</p>
              {card.hint && <p className="text-xs text-slate-400 italic">Hint: {card.hint}</p>}
            </div>

            {savedFlash && <p className="text-xs text-emerald-600 font-semibold text-center mt-2">Saved</p>}

            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={() => move(-1)}
                aria-label="Previous card"
                className="w-12 h-12 flex items-center justify-center rounded-full border-2 border-slate-200 text-slate-600 active:bg-slate-50"
              >
                <ChevronLeft size={22} />
              </button>
              <button
                onClick={startEdit}
                className="flex-1 bg-brand-500 active:bg-brand-600 text-white font-bold rounded-2xl py-3 flex items-center justify-center gap-2"
              >
                <Pencil size={17} /> Edit this card
              </button>
              <button
                onClick={() => move(1)}
                aria-label="Next card"
                className="w-12 h-12 flex items-center justify-center rounded-full border-2 border-slate-200 text-slate-600 active:bg-slate-50"
              >
                <ChevronRight size={22} />
              </button>
            </div>
            <p className="text-xs text-slate-400 text-center mt-2">Tip: swipe left or right on the card to flick through.</p>
          </div>
        )}
      </div>
    </div>
  );
}
