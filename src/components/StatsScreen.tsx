import { useEffect, useState } from 'react';
import { Zap, Target } from 'lucide-react';
import type { Card, DailyStat, ProfileId } from '@/lib/types';
import { MAX_STRENGTH } from '@/lib/types';
import { getAllStats } from '@/lib/db';
import { masteryLevel } from '@/lib/srs';

interface Props {
  cards: Card[];
  profile?: ProfileId;
  onDrill: () => void;
}

export function StatsScreen({ cards, profile, onDrill }: Props) {
  const [stats, setStats] = useState<DailyStat[]>([]);
  useEffect(() => {
    let alive = true;
    getAllStats(profile).then((s) => {
      if (alive) setStats(s);
    });
    return () => {
      alive = false;
    };
  }, [profile]);
  void stats;

  const totalReviews = cards.reduce((s, c) => s + c.reviewCount, 0);
  const totalCorrect = cards.reduce((s, c) => s + c.correctCount, 0);
  const accuracy = totalReviews > 0 ? Math.round((totalCorrect / totalReviews) * 100) : 0;
  const weakest = [...cards].sort((a, b) => a.strength - b.strength).slice(0, 5);

  const levels = ['new', 'learning', 'familiar', 'mastered'] as const;
  const counts = levels.map((l) => cards.filter((c) => masteryLevel(c.strength) === l).length);

  return (
    <div className="space-y-4 pb-6">
      <h2 className="text-xl font-extrabold text-slate-800 pt-2">Your progress</h2>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center">
          <Target size={18} className="mx-auto text-brand-500 mb-1" />
          <div className="text-xl font-extrabold text-slate-800">{cards.length}</div>
          <div className="text-[10px] font-semibold text-slate-400 uppercase">Cards</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center">
          <Zap size={18} className="mx-auto text-amber-500 mb-1" />
          <div className="text-xl font-extrabold text-slate-800">{totalReviews}</div>
          <div className="text-[10px] font-semibold text-slate-400 uppercase">Reviews</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center">
          <Target size={18} className="mx-auto text-emerald-500 mb-1" />
          <div className="text-xl font-extrabold text-slate-800">{accuracy}%</div>
          <div className="text-[10px] font-semibold text-slate-400 uppercase">Accuracy</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h3 className="font-bold text-sm text-slate-700 mb-3">Mastery breakdown</h3>
        {levels.map((l, i) => {
          const colors = ['bg-slate-300', 'bg-rose-400', 'bg-amber-400', 'bg-emerald-400'];
          const pct = cards.length > 0 ? (counts[i] / cards.length) * 100 : 0;
          return (
            <div key={l} className="flex items-center gap-3 mb-2.5">
              <span className="text-xs font-semibold text-slate-500 w-20 capitalize">{l}</span>
              <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full ${colors[i]} rounded-full transition-all`} style={{ width: `${pct}%` }} />
              </div>
              <span className="text-xs font-bold text-slate-600 w-8 text-right">{counts[i]}</span>
            </div>
          );
        })}
      </div>

      {weakest.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="font-bold text-sm text-slate-700 mb-3">Weakest cards</h3>
          <div className="space-y-2">
            {weakest.map((c) => (
              <div key={c.id} className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-700 truncate">{c.frontText || c.backText}</p>
                  <p className="text-xs text-slate-400">{c.deck}</p>
                </div>
                <div className="flex gap-0.5">
                  {Array.from({ length: MAX_STRENGTH }).map((_, i) => (
                    <div
                      key={i}
                      className={`w-2.5 h-4 rounded-sm ${
                        i < c.strength ? (c.strength >= 4 ? 'bg-emerald-400' : 'bg-amber-400') : 'bg-slate-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={onDrill}
            className="mt-4 w-full bg-brand-500 active:bg-brand-600 text-white font-bold rounded-xl py-3 text-sm"
          >
            Drill weakest cards
          </button>
        </div>
      )}
    </div>
  );
}
