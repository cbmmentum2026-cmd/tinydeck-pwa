import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, RotateCcw, Lightbulb, AlertCircle } from 'lucide-react';
import type { Card, ProfileId } from '@/lib/types';
import type { Challenge } from '@/lib/study';
import { buildRound } from '@/lib/study';
import { gradeCard } from '@/lib/srs';
import { putCard, bumpDailyStat, getSettings, saveSettings, todayStr } from '@/lib/db';
import { CardImage } from '@/components/CardImage';

interface Props {
  cards: Card[];
  profile?: ProfileId;
  onSessionComplete?: () => void;
  onExit: () => void;
}

const ROUND_SIZE = 5;

export function StudySession({ cards, profile, onSessionComplete, onExit }: Props) {
  const [queue, setQueue] = useState<Card[]>(cards);
  const [roundNum, setRoundNum] = useState(0);
  const [sessionStats, setSessionStats] = useState({ done: 0, correct: 0, xp: 0 });
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const challenges = useMemo<Challenge[]>(
    () => buildRound(queue, Math.min(ROUND_SIZE, queue.length)),
    [queue, roundNum]
  );

  const [idx, setIdx] = useState(0);
  const [answered, setAnswered] = useState<null | boolean>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [correctIds, setCorrectIds] = useState<Set<string>>(new Set());
  const [grading, setGrading] = useState(false);

  const challenge = challenges[idx];
  const totalInRound = challenges.length;

  // The round is rebuilt from the queue via useMemo keyed on roundNum; if the
  // queue shrank between renders (or a round rebuilt empty), fall back to the
  // session summary instead of rendering nothing.
  useEffect(() => {
    if (!finished && challenges.length === 0) setFinished(true);
  }, [finished, challenges.length]);

  async function grade(correct: boolean) {
    if (answered !== null || !challenge || grading) return;
    setGrading(true);
    setError(null);
    try {
      setAnswered(correct);
      setPicked(null);
      if (correct) {
        setCorrectIds((s) => new Set(s).add(challenge.card.id));
        setFlipped(true);
      }
      const updated = gradeCard(challenge.card, correct);
      await putCard(updated, profile);
      const gainedXp = correct ? (challenge.type === 'recall' ? 12 : 10) : 2;
      setSessionStats((s) => ({ done: s.done + 1, correct: s.correct + (correct ? 1 : 0), xp: s.xp + gainedXp }));
      await bumpDailyStat({ xp: gainedXp, reviewed: 1, correct: correct ? 1 : 0 }, profile);
      const st = await getSettings(profile);
      const today = todayStr();
      if (st.lastStudyDate !== today) {
        const yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        await saveSettings(
          {
            ...st,
            streak: st.lastStudyDate === yest ? st.streak + 1 : 1,
            lastStudyDate: today,
            xp: st.xp + gainedXp,
          },
          profile
        );
      } else {
        await saveSettings({ ...st, xp: st.xp + gainedXp }, profile);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to grade answer';
      setError(message);
      setAnswered(null);
      setFlipped(false);
      setPicked(null);
    } finally {
      setGrading(false);
    }
  }

  function next() {
    setAnswered(null);
    setFlipped(false);
    setShowHint(false);
    setError(null);
    if (idx + 1 < totalInRound) {
      setIdx(idx + 1);
    } else {
      const missedIds = queue.filter((c) => !correctIds.has(c.id));
      if (missedIds.length > 0) {
        setQueue(missedIds);
        setRoundNum((r) => r + 1);
        setIdx(0);
        setCorrectIds(new Set());
      } else {
        setFinished(true);
      }
    }
  }

  useEffect(() => {
    setIdx(0);
  }, [roundNum]);

  const notifiedCompleteRef = useRef(false);
  useEffect(() => {
    if (finished && !notifiedCompleteRef.current) {
      notifiedCompleteRef.current = true;
      onSessionComplete?.();
    }
  }, [finished, onSessionComplete]);

  if (finished || (!challenge && sessionStats.done > 0)) {
    return (
      <div className="min-h-screen bg-brand-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-white rounded-3xl shadow-xl p-8 w-full max-w-sm">
          <div className="w-20 h-20 mx-auto rounded-full bg-emerald-100 flex items-center justify-center mb-4">
            <Check size={40} className="text-emerald-500" />
          </div>
          <h2 className="text-2xl font-extrabold text-slate-800">Session complete!</h2>
          <p className="text-slate-500 mt-1">
            {sessionStats.correct}/{sessionStats.done} correct
          </p>
          <div className="flex justify-center gap-2 mt-3 text-amber-600 font-bold">
            +{sessionStats.xp} XP
          </div>
          <button
            onClick={onExit}
            className="mt-6 w-full bg-brand-500 active:bg-brand-600 text-white font-bold rounded-2xl py-3.5 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  if (!challenge) return null; // defensive: empty start queue is handled by the caller
  const progress = ((idx + (answered !== null ? 1 : 0)) / Math.max(totalInRound, 1)) * 100;

  return (
    <div className="min-h-screen bg-brand-50 flex flex-col">
      {/* Top bar */}
      <div className="px-4 pt-4">
        <div className="flex items-center gap-3">
          <button onClick={onExit} className="text-slate-400 active:text-slate-600 p-1">
            <X size={24} />
          </button>
          <div className="flex-1 h-3.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
        <p className="text-center text-xs text-slate-400 mt-1.5 font-semibold uppercase tracking-wide">
          {challenge.card.deck} · {challenge.type.replace('mc-', 'multiple choice: ').replace('-', ' ')}
        </p>
      </div>

      <div className="flex-1 px-4 py-4 max-w-lg w-full mx-auto flex flex-col">
        {error && (
          <div className="mb-3 px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-600 flex items-center gap-1.5">
            <AlertCircle size={12} className="shrink-0" />
            {error}
          </div>
        )}
        {challenge.type === 'flip' && (
          <div className="flex-1 flex flex-col">
            <FlipCard
              challenge={challenge}
              flipped={flipped || answered !== null}
              onFlip={() => setFlipped(true)}
              onGrade={grade}
              profile={profile}
              disabled={grading}
            />
            {answered !== null && (
              <button
                onClick={next}
                className="mt-4 w-full bg-brand-500 text-white font-bold rounded-2xl py-3.5 active:bg-brand-600"
              >
                Continue
              </button>
            )}
          </div>
        )}

        {challenge.type === 'recall' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex-1 flex flex-col">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-3">Recall check</p>
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-4">
              <CardImage src={challenge.card.frontImage} className="max-h-44 rounded-xl" profile={profile} />
              <p className="text-2xl font-bold text-slate-800">{challenge.prompt}</p>
              {challenge.card.hint && !answered && (
                <button
                  onClick={() => setShowHint(true)}
                  className="flex items-center gap-1 text-xs text-amber-600 font-semibold"
                >
                  <Lightbulb size={14} /> Hint
                </button>
              )}
              {showHint && challenge.card.hint && <p className="text-sm text-slate-500 italic">{challenge.card.hint}</p>}
              {answered !== null && (
                <div className="bg-brand-50 rounded-xl p-4 w-full">
                  <p className="text-xs font-bold text-brand-500 uppercase tracking-wide mb-1">Answer</p>
                  <p className="text-xl font-bold text-slate-800">{challenge.card.backText}</p>
                  {challenge.card.backImage && (
                    <CardImage src={challenge.card.backImage} className="max-h-32 mx-auto mt-2 rounded-lg" profile={profile} />
                  )}
                </div>
              )}
            </div>
            {error && answered === null && (
              <p className="mt-2 text-center text-xs text-rose-500 flex items-center justify-center gap-1">
                <AlertCircle size={12} /> {error}
              </p>
            )}
            {answered === null ? (
              <div className="grid grid-cols-2 gap-3 mt-4">
                <button
                  onClick={() => grade(false)}
                  disabled={grading}
                  className="bg-rose-50 border-2 border-rose-200 text-rose-600 font-bold rounded-2xl py-3.5 active:bg-rose-100 disabled:opacity-50 disabled:active:bg-rose-50"
                >
                  Didn&apos;t know it
                </button>
                <button
                  onClick={() => grade(true)}
                  disabled={grading}
                  className="bg-emerald-50 border-2 border-emerald-200 text-emerald-600 font-bold rounded-2xl py-3.5 active:bg-emerald-100 disabled:opacity-50 disabled:active:bg-emerald-50"
                >
                  I knew it
                </button>
              </div>
            ) : (
              <button
                onClick={next}
                className="mt-4 w-full bg-brand-500 text-white font-bold rounded-2xl py-3.5 active:bg-brand-600"
              >
                Continue
              </button>
            )}
          </div>
        )}

          {(challenge.type === 'mc-text' || challenge.type === 'mc-image-to-name' || challenge.type === 'mc-name-to-image') && (
            <div className="flex-1 flex flex-col">
              <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 text-center">
                {challenge.promptImage && (
                  <CardImage src={challenge.promptImage} className="max-h-44 mx-auto rounded-xl mb-4" profile={profile} />
                )}
                <p className="text-2xl font-bold text-slate-800">{challenge.prompt}</p>
              </div>
              <div className="mt-4 space-y-2.5">
                {challenge.options.map((opt, i) => {
                  const isPicked = picked === opt.label + i;
                  const reveal = answered !== null;
                  const state = !reveal
                    ? 'idle'
                    : opt.correct
                    ? 'correct'
                    : isPicked
                    ? 'wrong'
                    : 'dim';
                  return (
                    <button
                      key={i}
                      disabled={reveal || grading}
                      onClick={() => {
                        setPicked(opt.label + i);
                        grade(opt.correct);
                      }}
                      className={`w-full rounded-2xl border-2 p-3.5 flex items-center justify-center font-semibold transition-all ${
                        state === 'idle'
                          ? 'bg-white border-slate-200 active:border-brand-400 text-slate-700'
                          : state === 'correct'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-700'
                          : state === 'wrong'
                          ? 'bg-rose-50 border-rose-400 text-rose-700'
                          : 'bg-slate-50 border-slate-100 text-slate-300'
                      }`}
                    >
                      {opt.image ? (
                        <CardImage src={opt.image} className="max-h-24 rounded-lg" profile={profile} />
                      ) : (
                        opt.label
                      )}
                      {state === 'correct' && <Check size={18} className="absolute right-6" />}
                    </button>
                  );
                })}
             </div>
             {error && (
               <p className="mt-2 text-center text-xs text-rose-500 flex items-center justify-center gap-1">
                 <AlertCircle size={12} /> {error}
               </p>
             )}
             {answered !== null && (
               <button
                 onClick={next}
                 className="mt-4 w-full bg-brand-500 text-white font-bold rounded-2xl py-3.5 active:bg-brand-600"
               >
                 Continue
               </button>
             )}
           </div>
         )}
      </div>
    </div>
  );
}

function FlipCard({
  challenge,
  flipped,
  onFlip,
  onGrade,
  profile,
  disabled,
}: {
  challenge: Challenge;
  flipped: boolean;
  onFlip: () => void;
  onGrade: (correct: boolean) => void;
  profile?: ProfileId;
  disabled?: boolean;
}) {
  const card = challenge.card;
  return (
    <div className="flex-1 flex flex-col">
      <button
        onClick={onFlip}
        className={`flex-1 rounded-3xl shadow-sm border-2 p-6 flex flex-col items-center justify-center text-center gap-4 transition-colors ${
          flipped ? 'bg-brand-500 border-brand-600 text-white' : 'bg-white border-slate-200 text-slate-800'
        }`}
      >
        {!flipped ? (
          <>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wide">Tap to flip</p>
            <CardImage src={card.frontImage} className="max-h-44 rounded-xl" profile={profile} />
            <p className="text-2xl font-bold">{card.frontText}</p>
            {card.hint && (
              <p className="text-sm text-slate-400 italic flex items-center gap-1">
                <Lightbulb size={14} /> {card.hint}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-xs font-bold text-brand-200 uppercase tracking-wide">Answer</p>
            <CardImage src={card.backImage} className="max-h-44 rounded-xl" profile={profile} />
            <p className="text-2xl font-bold">{card.backText}</p>
          </>
        )}
      </button>
       {flipped && <FlipFooter onGrade={onGrade} disabled={disabled} />}
    </div>
  );
}

function FlipFooter({ onGrade, disabled }: { onGrade: (c: boolean) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 mt-4">
      <button
        onClick={() => onGrade(false)}
        disabled={disabled}
        className="bg-rose-50 border-2 border-rose-200 text-rose-600 font-bold rounded-2xl py-3.5 active:bg-rose-100 disabled:opacity-50 disabled:active:bg-rose-50"
      >
        <RotateCcw size={16} className="inline mr-1" /> Missed it
      </button>
      <button
        onClick={() => onGrade(true)}
        disabled={disabled}
        className="bg-emerald-50 border-2 border-emerald-200 text-emerald-600 font-bold rounded-2xl py-3.5 active:bg-emerald-100 disabled:opacity-50 disabled:active:bg-emerald-50"
      >
        <Check size={16} className="inline mr-1" /> Got it
      </button>
    </div>
  );
}
