import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Download, Upload, Link2, CheckCircle2, AlertCircle, Clock, Cloud, Users } from 'lucide-react';
import type { Card, ProfileId, Settings } from '@/lib/types';
import { saveSettings, exportBackup, importBackup } from '@/lib/db';
import { syncFromCsv, parseCsv } from '@/lib/sync';
import { PROFILES } from '@/lib/profile';

interface Props {
  settings: Settings;
  cards: Card[];
  profile?: ProfileId;
  onProfileChange?: (profile: ProfileId) => void;
  onRefresh: () => void;
  onSync: () => void;
  syncing: boolean;
  syncMessage: string | null;
  cloudSyncing?: boolean;
  onCloudSync?: () => void;
}

export function SettingsScreen({
  settings,
  cards,
  profile,
  onProfileChange,
  onRefresh,
  onSync,
  syncing,
  syncMessage,
  cloudSyncing,
  onCloudSync,
}: Props) {
  const activeProfile: ProfileId = profile ?? settings.profileId ?? 'CB';
  const [url, setUrl] = useState(settings.sheetsCsvUrl);
  useEffect(() => {
    setUrl(settings.sheetsCsvUrl);
  }, [settings.sheetsCsvUrl, activeProfile]);
  const [saved, setSaved] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  async function saveUrl() {
    await saveSettings({ ...settings, sheetsCsvUrl: url.trim() }, activeProfile);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    onRefresh();
  }

  async function importCsvFile(file: File) {
    try {
      const text = await file.text();
      parseCsv(text); // validates it parses
      const res = await syncFromCsv(text, undefined, activeProfile);
      setMsg(`Imported: ${res.added} new, ${res.updated} updated`);
      setIsError(false);
      onRefresh();
    } catch (e) {
      setMsg(`Import failed: ${e instanceof Error ? e.message : 'bad file'}`);
      setIsError(true);
    }
    setTimeout(() => setMsg(null), 6000);
  }

  async function downloadBackup() {
    const json = await exportBackup(activeProfile);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tinydeck-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importBackupFile(file: File) {
    try {
      const json = await file.text();
      const res = await importBackup(json, activeProfile);
      setMsg(`Restored ${res.cards} cards and ${res.images} images`);
      setIsError(false);
      onRefresh();
    } catch (e) {
      setMsg(`Restore failed: ${e instanceof Error ? e.message : 'bad file'}`);
      setIsError(true);
    }
    setTimeout(() => setMsg(null), 6000);
  }

  const lastSync = settings.lastSyncAt ? new Date(settings.lastSyncAt).toLocaleString() : 'never';
  const lastCloudSync = settings.lastCloudSyncAt ? new Date(settings.lastCloudSyncAt).toLocaleString() : 'never';

  return (
    <div className="space-y-4 pb-6">
      <h2 className="text-xl font-extrabold text-slate-800 pt-2">Settings</h2>

      {/* Profile switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h3 className="font-bold text-sm text-slate-700 flex items-center gap-2">
          <Users size={16} className="text-brand-500" /> Profile
        </h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          Each profile keeps its own progress, XP, streak, daily stats, and synced sheet link on this device and in
          the cloud. Card content from the sheet is shared.
        </p>
        <div className="flex bg-slate-100 rounded-full p-0.5 w-fit" role="tablist" aria-label="Active profile">
          {PROFILES.map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={activeProfile === p}
              onClick={() => onProfileChange?.(p)}
              className={`text-xs font-bold rounded-full px-4 py-2 transition-colors ${
                activeProfile === p ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-600 active:bg-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Supabase cloud sync */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h3 className="font-bold text-sm text-slate-700 flex items-center gap-2">
          <Cloud size={16} className="text-brand-500" /> Cloud sync (Supabase)
        </h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          Progress for “{activeProfile}” syncs with Supabase and merges non-destructively — your progress is never
          wiped. Offline or without a connection, everything keeps working from local storage.
        </p>
        <button
          onClick={onCloudSync}
          disabled={cloudSyncing || !onCloudSync}
          className="w-full bg-slate-100 disabled:opacity-50 active:bg-slate-200 text-slate-700 font-bold rounded-xl py-2.5 text-sm flex items-center justify-center gap-1.5"
        >
          <RefreshCw size={15} className={cloudSyncing ? 'animate-spin' : ''} />
          {cloudSyncing ? 'Cloud syncing...' : 'Sync now (cloud)'}
        </button>
        <p className="text-xs text-slate-400 flex items-center gap-1.5">
          <Clock size={12} /> Last cloud sync: {lastCloudSync}
        </p>
      </div>

      {/* Google Sheets sync */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h3 className="font-bold text-sm text-slate-700 flex items-center gap-2">
          <Link2 size={16} className="text-brand-500" /> Google Sheets sync
        </h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          In Google Sheets: File → Share → Publish to web → choose “CSV”. Paste that link here. Syncing never deletes
          your cards — it only adds new ones and updates text and images, keeping each card&apos;s memory strength.
        </p>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://docs.google.com/spreadsheets/.../pub?output=csv"
          className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand-400"
        />
        <div className="flex gap-2">
          <button
            onClick={saveUrl}
            className="flex-1 bg-slate-100 active:bg-slate-200 text-slate-700 font-bold rounded-xl py-2.5 text-sm"
          >
            {saved ? 'Saved' : 'Save link'}
          </button>
          <button
            onClick={onSync}
            disabled={syncing}
            className="flex-1 bg-brand-500 disabled:opacity-50 active:bg-brand-600 text-white font-bold rounded-xl py-2.5 text-sm flex items-center justify-center gap-1.5"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Syncing...' : 'Sync now'}
          </button>
        </div>
        <label className="flex items-center justify-between text-sm text-slate-600">
          Auto-sync when online
          <input
            type="checkbox"
            checked={settings.autoSync}
            onChange={async (e) => {
              await saveSettings({ ...settings, autoSync: e.target.checked }, activeProfile);
              onRefresh();
            }}
            className="w-5 h-5 accent-brand-500"
          />
        </label>
        <p className="text-xs text-slate-400 flex items-center gap-1.5">
          <Clock size={12} /> Last sync: {lastSync}
        </p>
        {(syncMessage || msg) && (
          <p className={`text-xs font-semibold flex items-start gap-1.5 ${isError ? 'text-rose-500' : 'text-emerald-600'}`}>
            {isError ? <AlertCircle size={14} className="shrink-0 mt-0.5" /> : <CheckCircle2 size={14} className="shrink-0 mt-0.5" />}
            {syncMessage || msg}
          </p>
        )}
      </div>

      {/* CSV file import */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <h3 className="font-bold text-sm text-slate-700">Import CSV file</h3>
        <p className="text-xs text-slate-500">Offline alternative: import a .csv file directly.</p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importCsvFile(f);
          }}
          className="text-sm text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-brand-50 file:text-brand-600 file:font-bold file:px-4 file:py-2"
        />
      </div>

      {/* Backup */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h3 className="font-bold text-sm text-slate-700">Backup</h3>
        <button
          onClick={downloadBackup}
          className="w-full bg-slate-100 active:bg-slate-200 text-slate-700 font-bold rounded-xl py-2.5 text-sm flex items-center justify-center gap-2"
        >
          <Download size={15} /> Export JSON backup
        </button>
        <button
          onClick={() => importRef.current?.click()}
          className="w-full bg-slate-100 active:bg-slate-200 text-slate-700 font-bold rounded-xl py-2.5 text-sm flex items-center justify-center gap-2"
        >
          <Upload size={15} /> Import JSON backup
        </button>
        <input
          ref={importRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importBackupFile(f);
          }}
        />
        <p className="text-xs text-slate-400">{cards.length} cards stored on this device</p>
      </div>

      {/* Sheet format */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h3 className="font-bold text-sm text-slate-700 mb-2">Sheet format</h3>
        <code className="block text-[11px] bg-slate-50 rounded-lg p-3 text-slate-600 leading-relaxed overflow-x-auto">
          id,deck,tags,front_text,front_image,back_text,back_image,hint
        </code>
        <p className="text-xs text-slate-500 mt-2">
          Image columns accept a URL, a raw &lt;svg&gt;...&lt;/svg&gt; string, or can be left empty. Multiple tags are
          separated by semicolons.
        </p>
      </div>
    </div>
  );
}
