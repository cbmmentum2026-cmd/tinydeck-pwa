import { useState, useRef } from 'react';
import { X, Camera, Trash2, Save } from 'lucide-react';
import type { Card, ProfileId } from '@/lib/types';
import { putCard, putImage, deleteCard } from '@/lib/db';
import { useCardImageSrc } from '@/components/CardImage';

interface Props {
  card: Card | null;
  profile?: ProfileId;
  decks: string[];
  allTags: string[];
  onClose: () => void;
  onSaved: () => void;
}

function ImagePicker({
  value,
  onChange,
  label,
  cardId,
  side,
  profile,
}: {
  value?: string;
  onChange: (v?: string) => void;
  label: string;
  cardId: string;
  side: string;
  profile?: ProfileId;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const resolved = useCardImageSrc(value, profile);

  async function pickFile(f: File) {
    const key = `img-${cardId}-${side}-${Date.now()}`;
    await putImage({ key, blob: f, fetchedAt: Date.now() }, profile);
    onChange(key);
  }

  return (
    <div>
      <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">{label}</label>
      <div className="mt-1.5 flex gap-2 items-start">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="shrink-0 w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 active:bg-slate-50"
        >
          {resolved ? (
            <img src={resolved} alt="" className="w-full h-full object-cover rounded-xl" />
          ) : (
            <>
              <Camera size={22} />
              <span className="text-[10px] mt-1">Photo</span>
            </>
          )}
        </button>
        <div className="flex-1 space-y-1.5">
          <input
            value={value && !value.startsWith('img-') && !value.startsWith('<svg') ? value : ''}
            onChange={(e) => onChange(e.target.value || undefined)}
            placeholder="Paste image URL or <svg>..."
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="text-xs bg-slate-100 text-slate-600 font-semibold rounded-lg px-2.5 py-1.5"
            >
              Upload from phone
            </button>
            {value && (
              <button
                type="button"
                onClick={() => onChange(undefined)}
                className="text-xs bg-rose-50 text-rose-500 font-semibold rounded-lg px-2.5 py-1.5"
              >
                Remove
              </button>
            )}
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) pickFile(f);
          }}
        />
      </div>
    </div>
  );
}

export function CardEditor({ card, profile, decks, allTags, onClose, onSaved }: Props) {
  const [deck, setDeck] = useState(card?.deck || '');
  const [tags, setTags] = useState((card?.tags || []).join(', '));
  const [frontText, setFrontText] = useState(card?.frontText || '');
  const [frontImage, setFrontImage] = useState(card?.frontImage);
  const [backText, setBackText] = useState(card?.backText || '');
  const [backImage, setBackImage] = useState(card?.backImage);
  const [hint, setHint] = useState(card?.hint || '');
  const [saving, setSaving] = useState(false);
  const id = card?.id || `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function save() {
    if (!frontText.trim() && !backText.trim() && !frontImage && !backImage) return;
    setSaving(true);
    const now = Date.now();
    const existing = card;
    await putCard({
      id,
      deck: deck.trim() || 'General',
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      frontText: frontText.trim(),
      frontImage,
      backText: backText.trim(),
      backImage,
      hint: hint.trim() || undefined,
      strength: existing?.strength ?? 0,
      reviewCount: existing?.reviewCount ?? 0,
      correctCount: existing?.correctCount ?? 0,
      ease: existing?.ease ?? 2.5,
      intervalDays: existing?.intervalDays ?? 0,
      reps: existing?.reps ?? 0,
      dueAt: existing?.dueAt ?? now,
      lastReviewedAt: existing?.lastReviewedAt,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }, profile);
    setSaving(false);
    onSaved();
  }

  async function remove() {
    if (!card) return;
    await deleteCard(card.id, profile);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-5 pb-8 space-y-4">
        <div className="flex items-center justify-between sticky top-0 bg-white pb-2">
          <h2 className="text-lg font-extrabold text-slate-800">{card ? 'Edit card' : 'New card'}</h2>
          <div className="flex gap-2">
            {card && (
              <button onClick={remove} className="p-2 text-rose-500 active:bg-rose-50 rounded-full">
                <Trash2 size={20} />
              </button>
            )}
            <button onClick={onClose} className="p-2 text-slate-400 active:bg-slate-100 rounded-full">
              <X size={20} />
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Deck</label>
          <input
            value={deck}
            onChange={(e) => setDeck(e.target.value)}
            list="deck-list"
            placeholder="e.g. Spanish Basics"
            className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
          <datalist id="deck-list">
            {decks.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Tags (comma separated)</label>
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            list="tag-list"
            placeholder="vocabulary, food"
            className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
          <datalist id="tag-list">
            {allTags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Front text</label>
          <input
            value={frontText}
            onChange={(e) => setFrontText(e.target.value)}
            placeholder="Question or prompt"
            className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
        </div>

        <ImagePicker label="Front image" value={frontImage} onChange={setFrontImage} cardId={id} side="front" profile={profile} />

        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Back text</label>
          <input
            value={backText}
            onChange={(e) => setBackText(e.target.value)}
            placeholder="Answer"
            className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
        </div>

        <ImagePicker label="Back image" value={backImage} onChange={setBackImage} cardId={id} side="back" profile={profile} />

        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Hint (optional)</label>
          <input
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            className="mt-1.5 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
        </div>

        <button
          onClick={save}
          disabled={saving}
          className="w-full bg-brand-500 disabled:opacity-50 text-white font-bold rounded-2xl py-3.5 flex items-center justify-center gap-2 active:bg-brand-600"
        >
          <Save size={18} /> {saving ? 'Saving...' : 'Save card'}
        </button>
      </div>
    </div>
  );
}
