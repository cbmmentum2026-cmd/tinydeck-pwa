import { User, Users, Zap, Flame, CheckCircle2 } from 'lucide-react';
import type { ProfileId } from '@/lib/types';
import { PROFILES } from '@/lib/profile';

interface Props {
  onSelect: (profile: ProfileId) => void;
  onSwitch?: () => void;
  isInitialLoad?: boolean;
}

export function ProfilePicker({ onSelect, onSwitch, isInitialLoad = true }: Props) {
  const profiles: { id: ProfileId; name: string; icon: string; color: string }[] = [
    { id: 'CB', name: 'CB', icon: '👤', color: 'bg-brand-500' },
    { id: 'Guest', name: 'Guest', icon: '👥', color: 'bg-amber-500' },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-brand-50 to-amber-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-brand-500 to-amber-500 mb-4 shadow-lg">
            <Users size={32} className="text-white" />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-800">Welcome to TinyDeck</h1>
          <p className="text-slate-500 mt-2">Choose your profile to continue</p>
        </div>

        <div className="space-y-3">
          {profiles.map((profile) => (
            <button
              key={profile.id}
              onClick={() => onSelect(profile.id)}
              className="w-full relative group flex items-center gap-4 p-5 bg-white/80 backdrop-blur-sm rounded-2xl border border-slate-200 shadow-sm hover:shadow-lg hover:border-brand-300 active:scale-[0.98] transition-all duration-200"
            >
              <div className={`w-14 h-14 rounded-xl ${profile.color} flex items-center justify-center text-2xl shrink-0`}>
                {profile.icon}
              </div>
              <div className="flex-1 text-left">
                <p className="text-xl font-bold text-slate-800">{profile.name}</p>
                <p className="text-sm text-slate-400 mt-0.5">
                  {profile.id === 'CB' ? 'Your personal decks & progress' : 'Shared practice mode'}
                </p>
              </div>
              <CheckCircle2 size={24} className="text-brand-500 opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
          ))}
        </div>

        {!isInitialLoad && onSwitch && (
          <button
            onClick={onSwitch}
            className="mt-6 w-full text-sm text-slate-500 hover:text-slate-700 font-medium flex items-center justify-center gap-1.5"
          >
            <User size={16} /> Not you? Switch profile
          </button>
        )}

        <p className="mt-8 text-center text-xs text-slate-400">
          Each profile keeps its own cards, progress, XP, streak, and sheet link.
        </p>
      </div>
    </div>
  );
}