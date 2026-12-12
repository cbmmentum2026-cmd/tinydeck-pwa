import { useMemo, useState } from 'react';
import { Plus, Trash2, Play, Package, Check, Search } from 'lucide-react';
import type { Card, CardPack, ProfileId } from '@/lib/types';
import { CardBrowser } from '@/components/CardBrowser';

interface Props {
  cards: Card[];
  packs: CardPack[];
  profile: ProfileId;
  onSavePack: (pack: CardPack) => void;
  onDeletePack: (id: string) => void;
  onStartSession: (pack: CardPack) => void;
  onCardsChanged: () => void;
}

export function CustomPacksScreen({ cards, packs, profile, onSavePack, onDeletePack, onStartSession, onCardsChanged }: Props) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [browsing, setBrowsing] = useState<Card[] | null>(null);

  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const filtered = useMemo(() => {
    if (!search.trim()) return cards;
    const q = search.toLowerCase();
    return cards.filter(
      (c) =>
        c.frontText.toLowerCase().includes(q) ||
        c.backText.toLowerCase().includes(q) ||
        c.deck.toLowerCase().includes(q)
    );
  }, [cards, search]);

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function createPack() {
    if (!name.trim() || selected.size === 0) return;
    onSavePack({
      id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim(),
      cardIds: [...selected],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setCreating(false);
    setName('');
    setSelected(new Set());
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wide px-1">Custom packs</h2>
        <button
          onClick={() => setCreating(true)}
          className="bg-brand-500 active:bg-brand-600 text-white rounded-xl px-3.5 py-2 shadow-sm flex items-center gap-1.5 text-sm font-semibold"
        >
          <Plus size={16} /> New pack
        </button>
      </div>

      {packs.length === 0 && !creating && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
          <Package size={32} className="mx-auto text-slate-300 mb-2" />
          <p className="font-semibold text-slate-700">No custom packs yet</p>
          <p className="text-sm text-slate-500 mt-1">
            Group cards into your own packs and study them directly. Packs are saved for the “{profile}” profile.
          </p>
        </div>
      )}

      {packs.map((p) => {
        const packCards = p.cardIds.map((id) => byId.get(id)).filter((c): c is Card => Boolean(c));
        return (
          <div key={p.id} className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-800">{p.name}</h3>
                <p className="text-xs text-slate-400">
                  {packCards.length} card{packCards.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => onDeletePack(p.id)}
                  aria-label={`Delete pack ${p.name}`}
                  className="w-11 h-11 flex items-center justify-center rounded-full text-rose-400 active:bg-rose-50"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <button
                disabled={packCards.length === 0}
                onClick={() => onStartSession(p)}
                className="flex-1 bg-amber-400 active:bg-amber-500 disabled:bg-slate-100 disabled:text-slate-400 text-slate-900 font-bold rounded-xl py-2.5 flex items-center justify-center gap-1.5 text-sm"
              >
                <Play size={16} fill="currentColor" /> Study pack
              </button>
              <button
                disabled={packCards.length === 0}
                onClick={() => setBrowsing(packCards)}
                className="flex-1 bg-white border-2 border-brand-200 active:bg-brand-50 text-brand-700 font-bold rounded-xl py-2.5 text-sm"
              >
                Browse / edit
              </button>
            </div>
          </div>
        );
      })}

      {creating && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-5">
            <h2 className="text-lg font-extrabold text-slate-800">New custom pack</h2>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Pack name, e.g. Exam prep"
              className="mt-3 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
            />
            <div className="mt-3 flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2 border border-slate-200">
              <Search size={15} className="text-slate-400 shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter cards..."
                className="w-full text-sm outline-none bg-transparent"
              />
            </div>
            <p className="text-xs text-slate-400 mt-2 mb-1">{selected.size} selected</p>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {filtered.map((c) => {
                const on = selected.has(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggle(c.id)}
                    className={`w-full text-left rounded-xl border-2 px-3 py-2.5 flex items-center gap-2 transition-colors ${
                      on ? 'bg-brand-50 border-brand-400' : 'bg-white border-slate-200'
                    }`}
                  >
                    <span
                      className={`shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center ${
                        on ? 'bg-brand-500 border-brand-500 text-white' : 'border-slate-300'
                      }`}
                    >
                      {on && <Check size={13} />}
                    </span>
                    <span className="text-sm text-slate-700 truncate">
                      {c.frontText || c.backText || c.deck}
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 && <p className="text-sm text-slate-400 text-center py-4">No cards match.</p>}
            </div>
            <div className="flex gap-2 mt-4 pb-[env(safe-area-inset-bottom)]">
              <button
                onClick={createPack}
                disabled={!name.trim() || selected.size === 0}
                className="flex-1 bg-brand-500 active:bg-brand-600 disabled:opacity-50 text-white font-bold rounded-2xl py-3"
              >
                Create pack
              </button>
              <button
                onClick={() => setCreating(false)}
                className="px-5 text-slate-500 font-bold rounded-2xl border-2 border-slate-200 active:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {browsing && (
        <CardBrowser
          cards={browsing}
          profile={profile}
          onCardSaved={onCardsChanged}
          onClose={() => setBrowsing(null)}
        />
      )}
    </div>
  );
}
