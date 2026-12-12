import { Play } from 'lucide-react';
import type { Card, DeckInfo, ProfileId } from '@/lib/types';
import { CardImage } from '@/components/CardImage';

interface Props {
  deck: DeckInfo;
  cards: Card[];
  mastery: number; // 0-100
  onStudy: () => void;
  profile?: ProfileId;
}

function MasteryRing({ pct }: { pct: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const color = pct >= 80 ? '#10b981' : pct >= 40 ? '#f59e0b' : '#f43f5e';
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" className="shrink-0 -rotate-90">
      <circle cx="26" cy="26" r={r} fill="none" stroke="#e2e8f0" strokeWidth="6" />
      <circle
        cx="26"
        cy="26"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        className="transition-all duration-500"
      />
      <text x="26" y="26" textAnchor="middle" dy="5" fontSize="12" fontWeight="800" fill="#334155" transform="rotate(90 26 26)">
        {pct}%
      </text>
    </svg>
  );
}

export function DeckCard({ deck, cards, mastery, onStudy, profile }: Props) {
  const due = cards.filter((c) => c.dueAt <= Date.now()).length;
  const preview = cards.find((c) => c.frontImage || c.backImage);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center gap-3 p-4">
        {preview ? (
          <div className="w-[52px] h-[52px] rounded-xl overflow-hidden bg-slate-100 shrink-0">
            <CardImage src={preview.frontImage || preview.backImage} className="w-full h-full object-cover" profile={profile} />
          </div>
        ) : null}
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-slate-800 truncate">{deck.name}</h3>
          <p className="text-xs text-slate-500">
            {cards.length} cards{due > 0 ? ` · ${due} due` : ' · all caught up'}
          </p>
          {deck.tags.length > 0 && (
            <div className="flex gap-1 flex-wrap mt-1">
              {deck.tags.slice(0, 3).map((t) => (
                <span key={t} className="text-[10px] bg-brand-50 text-brand-600 font-semibold rounded-full px-2 py-0.5">
                  {t}
                </span>
              ))}
              {deck.tags.length > 3 && <span className="text-[10px] text-slate-400">+{deck.tags.length - 3}</span>}
            </div>
          )}
        </div>
        <MasteryRing pct={mastery} />
      </div>
      <button
        onClick={onStudy}
        disabled={cards.length === 0}
        className="w-full bg-brand-50 active:bg-brand-100 disabled:opacity-50 text-brand-700 font-bold text-sm py-3 flex items-center justify-center gap-1.5 transition-colors border-t border-slate-100"
      >
        <Play size={15} fill="currentColor" /> Study this deck
      </button>
    </div>
  );
}
