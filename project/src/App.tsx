import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Layers,
  Settings as SettingsIcon,
  BarChart3,
  Flame,
  Zap,
  RefreshCw,
  Plus,
  WifiOff,
  Search,
  Play,
  Target,
} from 'lucide-react';
import type { Card, DeckInfo } from '@/lib/types';
import { DEFAULT_SHEETS_CSV_URL, MAX_STRENGTH } from '@/lib/types';
import { getAllCards, getSettings } from '@/lib/db';
import { deckMasteryPct, masteryLevel, pickWeakest } from '@/lib/srs';
import { DeckCard } from '@/components/DeckCard';
import { StudySession } from '@/components/StudySession';
import { SettingsScreen } from '@/components/SettingsScreen';
import { StatsScreen } from '@/components/StatsScreen';
import { CardEditor } from '@/components/CardEditor';
import { syncFromCsv, fetchCsv } from '@/lib/sync';

type Tab = 'home' | 'stats' | 'settings';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [cards, setCards] = useState<Card[]>([]);
  const [settings, setSettingsState] = useState<Awaited<ReturnType<typeof getSettings>> | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [studying, setStudying] = useState<{ cards: Card[] } | null>(null);
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [c, s] = await Promise.all([getAllCards(), getSettings()]);
    setCards(c);
    setSettingsState(s);
  }, []);

  useEffect(() => {
    refresh();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [refresh]);

  // Silent auto-sync when online (and immediately on a fresh device with 0 cards)
  useEffect(() => {
    const sheetUrl = (settings?.sheetsCsvUrl || DEFAULT_SHEETS_CSV_URL).trim();
    if (!settings?.autoSync || !sheetUrl || !online || syncing) return;
    const isEmptyDevice = cards.length === 0;
    const isStale = !settings.lastSyncAt || Date.now() - settings.lastSyncAt >= 5 * 60 * 1000;
    if (!isEmptyDevice && !isStale) return;
    doSync(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, settings?.autoSync, settings?.sheetsCsvUrl, settings?.lastSyncAt, cards.length]);

  const decks = useMemo<DeckInfo[]>(() => {
    const map = new Map<string, DeckInfo>();
    for (const c of cards) {
      const d = map.get(c.deck) || { name: c.deck, tags: [], category: 'General' };
      for (const t of c.tags) if (!d.tags.includes(t)) d.tags.push(t);
      map.set(c.deck, d);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [cards]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const c of cards) for (const t of c.tags) s.add(t);
    return [...s].sort();
  }, [cards]);

  const filteredCards = useMemo(
    () =>
      cards.filter((c) => {
        if (activeTag && !c.tags.includes(activeTag)) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          c.frontText.toLowerCase().includes(q) ||
          c.backText.toLowerCase().includes(q) ||
          c.deck.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q))
        );
      }),
    [cards, search, activeTag]
  );

  async function doSync(silent: boolean) {
    const sheetUrl = (settings?.sheetsCsvUrl || DEFAULT_SHEETS_CSV_URL).trim();
    if (!sheetUrl) {
      if (!silent) setSyncMsg('Add a Google Sheets CSV URL in Settings first.');
      return;
    }
    setSyncing(true);
    if (!silent) setSyncMsg('Syncing...');
    try {
      const csv = await fetchCsv(sheetUrl);
      const res = await syncFromCsv(csv, (m) => !silent && setSyncMsg(m));
      await refresh();
      setSyncMsg(
        `Synced: ${res.added} new, ${res.updated} updated, ${res.imagesCached} images cached`
      );
    } catch (e) {
      if (!silent) {
        setSyncMsg(`Sync failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      }
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMsg(null), 6000);
    }
  }

  if (!settings) {
    return (
      <div className="min-h-screen bg-brand-50 flex items-center justify-center">
        <RefreshCw className="animate-spin text-brand-500" size={28} />
      </div>
    );
  }

  if (studying) {
    return (
      <StudySession
        cards={studying.cards}
        onExit={() => {
          setStudying(null);
          refresh();
        }}
      />
    );
  }

  const dueCount = filteredCards.filter((c) => c.dueAt <= Date.now()).length;
  const weakest = pickWeakest(cards, 10);
  const mastered = cards.filter((c) => c.strength === MAX_STRENGTH).length;
  const totalStreak = settings.streak;

  return (
    <div className="min-h-screen bg-brand-50 pb-24 font-sans text-slate-800">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-gradient-to-b from-brand-600 to-brand-500 text-white rounded-b-3xl px-5 pt-6 pb-5 shadow-lg shadow-brand-900/20">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
              <Layers className="text-amber-300" size={26} />
              TinyDeck
            </h1>
            <p className="text-brand-100 text-sm mt-0.5">
              {cards.length} cards · {decks.length} decks
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 bg-white/15 rounded-full px-3 py-1.5">
              <Flame size={16} className="text-orange-300" />
              <span className="font-bold text-sm">{totalStreak}</span>
            </div>
            <div className="flex items-center gap-1 bg-white/15 rounded-full px-3 py-1.5">
              <Zap size={16} className="text-amber-300" />
              <span className="font-bold text-sm">{settings.xp}</span>
            </div>
          </div>
        </div>
        {!online && (
          <div className="mt-3 flex items-center gap-1.5 text-xs bg-white/15 rounded-lg px-2.5 py-1.5 w-fit">
            <WifiOff size={13} /> Offline — everything still works
          </div>
        )}
      </header>

      <main className="px-4 pt-4 max-w-lg mx-auto">
        {tab === 'home' && (
          <>
            {/* Search & filter */}
            <div className="flex gap-2 items-center mb-3">
              <div className="flex-1 flex items-center gap-2 bg-white rounded-xl px-3 py-2.5 shadow-sm border border-slate-200">
                <Search size={16} className="text-slate-400 shrink-0" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search cards, decks, tags..."
                  className="w-full text-sm outline-none bg-transparent"
                />
              </div>
              <button
                onClick={() => setEditing('new')}
                className="shrink-0 bg-brand-500 active:bg-brand-600 text-white rounded-xl px-3.5 py-2.5 shadow-sm flex items-center gap-1.5 text-sm font-semibold transition-colors"
              >
                <Plus size={16} /> Card
              </button>
            </div>

            {allTags.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-2 -mx-4 px-4 no-scrollbar">
                <button
                  onClick={() => setActiveTag(null)}
                  className={`shrink-0 text-xs font-semibold rounded-full px-3 py-1.5 border transition-colors ${
                    activeTag === null
                      ? 'bg-brand-500 text-white border-brand-500'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  All
                </button>
                {allTags.map((t) => (
                  <button
                    key={t}
                    onClick={() => setActiveTag(activeTag === t ? null : t)}
                    className={`shrink-0 text-xs font-semibold rounded-full px-3 py-1.5 border transition-colors ${
                      activeTag === t
                        ? 'bg-brand-500 text-white border-brand-500'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}

            {/* Study actions */}
            <div className="mt-3 space-y-2.5">
              <button
                disabled={dueCount === 0 || filteredCards.length === 0}
                onClick={() => setStudying({ cards: filteredCards })}
                className="w-full bg-amber-400 disabled:bg-slate-200 disabled:text-slate-400 active:bg-amber-500 text-slate-900 disabled:text-slate-400 font-bold rounded-2xl py-4 px-5 shadow-sm flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Play size={20} fill="currentColor" /> Study {dueCount > 0 ? `(${dueCount} due)` : ''}
                </span>
                <Target size={20} />
              </button>
              {weakest.length >= 4 && (
                <button
                  onClick={() => setStudying({ cards: weakest })}
                  className="w-full bg-white border-2 border-brand-200 active:bg-brand-50 text-brand-700 font-bold rounded-2xl py-3.5 px-5 flex items-center justify-center gap-2 transition-colors"
                >
                  <Zap size={18} /> Drill Weakest Cards
                </button>
              )}
            </div>

            {/* Sync */}
            <button
              onClick={() => doSync(false)}
              disabled={syncing}
              className="mt-3 w-full text-sm text-slate-500 flex items-center justify-center gap-1.5 py-2"
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Syncing...' : syncMsg || 'Sync now'}
            </button>

            {/* Deck list */}
            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wide mt-5 mb-2 px-1">Your decks</h2>
            {decks.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
                <Layers size={32} className="mx-auto text-slate-300 mb-2" />
                <p className="font-semibold text-slate-700">No cards yet</p>
                <p className="text-sm text-slate-500 mt-1">
                  {online
                    ? 'Fetching your Piping & P&ID Master Deck...'
                    : 'Connect online to pull your deck, or tap “Card” to create one.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {decks.map((d) => {
                  const deckCards = filteredCards.filter((c) => c.deck === d.name);
                  if (deckCards.length === 0) return null;
                  return (
                    <DeckCard
                      key={d.name}
                      deck={d}
                      cards={deckCards}
                      mastery={deckMasteryPct(deckCards)}
                      onStudy={() => setStudying({ cards: deckCards })}
                    />
                  );
                })}
              </div>
            )}

            {/* Mastery summary */}
            {cards.length > 0 && (
              <div className="mt-5 bg-white rounded-2xl border border-slate-200 p-4">
                <h3 className="font-bold text-sm text-slate-700 mb-3">Mastery breakdown</h3>
                <div className="grid grid-cols-4 gap-2 text-center">
                  {(['new', 'learning', 'familiar', 'mastered'] as const).map((lvl) => {
                    const n = cards.filter((c) => masteryLevel(c.strength) === lvl).length;
                    const colors: Record<string, string> = {
                      new: 'bg-slate-100 text-slate-600',
                      learning: 'bg-rose-100 text-rose-600',
                      familiar: 'bg-amber-100 text-amber-600',
                      mastered: 'bg-emerald-100 text-emerald-600',
                    };
                    return (
                      <div key={lvl} className={`rounded-xl py-2.5 ${colors[lvl]}`}>
                        <div className="text-lg font-extrabold">{n}</div>
                        <div className="text-[10px] uppercase tracking-wide font-semibold">{lvl}</div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-400 mt-3 text-center">
                  {mastered} of {cards.length} cards fully mastered
                </p>
              </div>
            )}
          </>
        )}

        {tab === 'stats' && <StatsScreen cards={cards} onDrill={() => setStudying({ cards: pickWeakest(cards, 10) })} />}
        {tab === 'settings' && (
          <SettingsScreen
            settings={settings}
            cards={cards}
            onRefresh={refresh}
            syncMessage={syncMsg}
            syncing={syncing}
            onSync={() => doSync(false)}
          />
        )}
      </main>

      {/* Bottom tab bar */}
      <nav className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-lg mx-auto grid grid-cols-3">
          {(
            [
              ['home', Layers, 'Decks'],
              ['stats', BarChart3, 'Stats'],
              ['settings', SettingsIcon, 'Settings'],
            ] as const
          ).map(([t, Icon, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex flex-col items-center py-2.5 gap-0.5 text-[10px] font-semibold transition-colors ${
                tab === t ? 'text-brand-600' : 'text-slate-400'
              }`}
            >
              <Icon size={22} />
              {label}
            </button>
          ))}
        </div>
      </nav>

      {editing && (
        <CardEditor
          card={editing === 'new' ? null : editing}
          decks={decks.map((d) => d.name)}
          allTags={allTags}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
