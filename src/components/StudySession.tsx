import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, RotateCcw, Lightbulb, AlertCircle, FastForward } from 'lucide-react';
import type { Card, ProfileId, SessionMode } from '@/lib/types';
import type { Challenge } from '@/lib/study';
import { buildRound } from '@/lib/study';
import { gradeCard } from '@/lib/srs';
import { putCard, bumpDailyStat, getSettings, saveSettings, todayStr } from '@/lib/db';
import { CardImage } from '@/components/CardImage';

interface Props {
  cards: Card[];
  mode: SessionMode;
  profile?: ProfileId;
  onSessionComplete?: () => void;
  onExit: () => void;
}

// How many times the session recycles the queue: short/standard run a fixed
// number of passes; "clear" runs until every card is answered correctly.
const PASSES: Record<SessionMode, number> = { short: 3, standard: 3, clear: Infinity };

const SWIPE_THRESHOLD_PX = 70;

export function StudySession({ cards, mode, profile, onSessionComplete, onExit }: Props) {
  const [queue, setQueue] = useState<Card[]>(cards);
  const [roundNum, setRoundNum] = useState(0);
  const [pass, setPass] = useState(1);
  const [sessionStats, setSessionStats] = useState({ done: 0, correct: 0, xp: 0 });
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const challenges = useMemo<Challenge[]>(
    () => buildRound(queue, queue.length, roundNum),
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const passLimit = PASSES[mode];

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
      if (missedIds.length > 0 && pass < passLimit) {
        setQueue(missedIds);
        setRoundNum((r) => r + 1);
        setIdx(0);
        setCorrectIds(new Set());
        setPass((p) => p + 1);
      } else {
        setFinished(true);
      }
    }
  }

  // Skip: move past the card without grading. Skipped cards are never added to
  // correctIds, so they naturally rejoin the next pass (or end the session in
  // the last pass of a fixed-length mode).
  function skip() {
    if (answered !== null || grading) return;
    setFlipped(false);
    setShowHint(false);
    if (idx + 1 < totalInRound) {
      setIdx(idx + 1);
    } else {
      const missedIds = queue.filter((c) => !correctIds.has(c.id));
      if (missedIds.length > 0 && pass < passLimit) {
        setQueue(missedIds);
        setRoundNum((r) => r + 1);
        setIdx(0);
        setCorrectIds(new Set());
        setPass((p) => p + 1);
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

  // Swipe-to-skip: horizontal drag across the card area skips when the card
  // hasn't been answered yet.
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  function onTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  }
  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || answered !== null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.5) skip();
  }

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
  const answeredWrong = answered === false;

  return (
    <div className="min-h-screen bg-brand-50 flex flex-col" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* Top bar — safe-area padding keeps the exit button clear of the iPhone notch/clock */}
      <div
        className="px-4 pt-4"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={onExit}
            aria-label="Exit session"
            className="shrink-0 w-11 h-11 -ml-1 flex items-center justify-center rounded-full bg-white border border-slate-200 shadow-sm text-slate-500 active:text-slate-800 active:bg-slate-100"
          >
            <X size={26} />
          </button>
          <div className="flex-1 h-3.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <button
            onClick={skip}
            disabled={answered !== null}
            aria-label="Skip card"
            className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full bg-white border border-slate-200 shadow-sm text-slate-500 active:text-slate-800 active:bg-slate-100 disabled:opacity-40"
          >
            <FastForward size={20} />
          </button>
        </div>
        <p className="text-center text-xs text-slate-400 mt-1.5 font-semibold uppercase tracking-wide">
          {challenge.card.deck} · pass {pass}
          {Number.isFinite(passLimit) ? ` of ${passLimit}` : ''} ·{' '}
          {challenge.type.replace('mc-', 'multiple choice: ').replace('-', ' ')}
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
            <div
              className={`flex-1 flex flex-col rounded-3xl transition-all ${
                answeredWrong ? 'ring-4 ring-rose-400 bg-rose-50' : ''
              }`}
            >
              <FlipCard
                challenge={challenge}
                flipped={flipped || answered !== null}
                onFlip={() => setFlipped(true)}
                onGrade={grade}
                profile={profile}
                disabled={grading}
                forcedWrong={answeredWrong}
              />
            </div>
            {answeredWrong && (
              <div className="mt-3 px-4 py-3 bg-rose-100 border-2 border-rose-300 rounded-2xl text-rose-700 font-bold text-center">
                Not quite — the correct answer is shown above
              </div>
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

        {challenge.type === 'recall' && (
          <div
            className={`rounded-3xl border shadow-sm p-6 flex-1 flex flex-col ${
              answeredWrong ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200'
            }`}
          >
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
                <div
                  className={`rounded-xl p-4 w-full ${answeredWrong ? 'bg-rose-100 border-2 border-rose-300' : 'bg-brand-50'}`}
                >
                  <p
                    className={`text-xs font-bold uppercase tracking-wide mb-1 ${
                      answeredWrong ? 'text-rose-500' : 'text-brand-500'
                    }`}
                  >
                    {answeredWrong ? 'Correct answer' : 'Answer'}
                  </p>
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
                        ? 'bg-rose-100 border-rose-500 text-rose-700 ring-2 ring-rose-300'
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
  forcedWrong,
}: {
  challenge: Challenge;
  flipped: boolean;
  onFlip: () => void;
  onGrade: (correct: boolean) => void;
  profile?: ProfileId;
  disabled?: boolean;
  forcedWrong?: boolean;
}) {
  const card = challenge.card;
  return (
    <div className="flex-1 flex flex-col">
      <button
        onClick={onFlip}
        className={`flex-1 rounded-3xl shadow-sm border-2 p-6 flex flex-col items-center justify-center text-center gap-4 transition-colors ${
          flipped
            ? forcedWrong
              ? 'bg-rose-500 border-rose-600 text-white'
              : 'bg-brand-500 border-brand-600 text-white'
            : 'bg-white border-slate-200 text-slate-800'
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
            <p className={`text-xs font-bold uppercase tracking-wide ${forcedWrong ? 'text-rose-100' : 'text-brand-200'}`}>
              Answer
            </p>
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
