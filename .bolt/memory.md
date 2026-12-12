# Project memory

## Product intent & audience

- Flashcard study app (Vite + React) with offline-first design; primary users study via multi-user profiles ("CB" and "Guest", Netflix-style profile switching).
- Core features to preserve: offline PWA, IndexedDB storage, Google Sheets CSV sync via `/api/sheets`, Supabase cloud sync. All changes must be additive — never remove or break existing functionality.

## Brand personality & voice

- Friendly, encouraging study tone; error messages should be clear and helpful, not technical (e.g., plain-language cloud sync failure messages instead of raw env-var/HTTP errors).

## Visual design & UX direction

- Mobile-first with bottom tab bar navigation (Study home, Packs tab, etc.).
- Session header: exit "X" button must be ≥44×44px touch target, header padded with `env(safe-area-inset-top)` so controls sit below the iPhone status bar and never overlap the timer.
- Wrong answers highlighted immediately in red: red highlight on multiple-choice picks; red ring + "Not quite" banner with correct answer for flip/recall cards.
- Swipe gestures (horizontal touch/pointer) used for card navigation — skip during sessions, next/prev in browse mode; buttons provided as fallbacks (skip arrow next to progress bar).
- Mode selectors shown inline before starting sessions.

## Decisions, constraints & rationale

- Supabase client reads `import.meta.env.VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` first, falling back to hardcoded project URL + anon key when env vars are missing/empty (stored in code, not in memory). Cloud sync targets `public.user_progress`; permission/RLS or HTTP errors surface as user-friendly messages.
- Session modes in study engine (`src/lib/study.ts`):
  - Short (5 cards): recycled in random order across passes, with varied prompt format on repeats (e.g., term/definition swapped) for short-term recall.
  - Standard (10 cards): ~3 passes, dropping correctly-answered cards.
  - Until All Clear: missed cards recycle until every card answered correctly once.
- Skipped cards rejoin on the next pass (skip is not a grade).
- Card packs: per-profile CRUD in IndexedDB (`CardPack` type in `db.ts`); packs can be built from existing cards (search + multi-select) or new cards, and launched into study/browse sessions. Browse/edit saves card changes to active user's IndexedDB and syncs to Supabase.
- Session mode selection applies to all entry points: Study button, weakest-cards drill, deck study, and packs.
- Key files: `src/lib/study.ts` (session engine), `src/lib/db.ts` (IndexedDB + packs), `StudySession.tsx` (rewritten for modes/swipe/feedback), session mode selector, Browse/Study screen, Packs screen, `App.tsx` (tab wiring).

## Open questions & assumptions

- Supabase fallback credentials are public anon-key material; assume RLS policies on `user_progress` permit per-profile sync — errors surface gracefully if not.
- Assumed 5/10 card defaults for Short/Standard are acceptable; pass counts and dwindling heuristics may need tuning from usage.
- Pack sharing between profiles is not supported (per-profile scope only); future cross-profile sharing is a possible ask.
- Whether custom-pack cards should also be editable from the main deck editor (currently editable via Browse/Study) is unconfirmed.