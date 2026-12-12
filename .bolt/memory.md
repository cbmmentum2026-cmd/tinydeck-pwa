# Project memory

## Product intent & audience

- Vite React flashcard study PWA (decks, study sessions, review scheduling) with two users: "CB" (primary) and "Guest" (no passwords).
- Must remain offline-capable; cloud sync is additive, never destructive.

## Brand personality & voice

- Friendly, plain-language feedback in UI; error messages surface exact details (err.message / HTTP status), not generic text.

## Visual design & UX direction

- Netflix-style profile picker on first load and via "Switch Profile"; "Sync now (cloud)" button available in Settings and on home screen.
- Study flow: flip card → grade → feedback with Continue button → next card or session summary; sessions should never blank out.
- Avoid: trapping users on stale bundles (SW must always fetch fresh HTML, never intercept `/api/*`).

## Decisions, constraints & rationale

- All data isolated per profile in IndexedDB: `sheets_csv_url`, imported cards/decks, per-card review state (`strength`, `reviewCount`, `correctCount`, `ease`, `intervalDays`, `reps`, `dueAt`, `lastReviewedAt`), `xp`, `streak`, `lastStudyDate`, daily `stats`.
- Study freeze root cause (fixed): `FlipCard` in StudySession.tsx used `profile`/`grading` without receiving them as props, crashing after first grade; safety net added so sessions always end at summary.
- Profile picker fix: selecting the same profile shown on first load now closes the picker.
- Supabase cloud sync uses `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from `import.meta.env`; missing config or offline → graceful local-only fallback. `public.user_progress` table created (didn't exist, sync was failing silently): `user_id` (PK: 'CB'|'Guest'), `sheets_csv_url`, `cards_state` (jsonb: review states + card content so new devices pull cards), `stats` (jsonb), `xp`, `streak`, `last_study_date`, `updated_at`.
- Merge rules: per card higher `reviewCount` wins (newer `lastReviewedAt` on ties); higher `xp`/`streak` win; daily stats merged by date with higher counts. Auto-sync on app open (online), profile switch, session completion; manual "Sync now".
- Google Sheets sync via Vercel proxy `api/sheets.js` (`/api/sheets?url=<encoded>`), direct fetch fallback in dev; proxy returns CSV with `no-store`. Startup auto-sync only after IndexedDB settings/cards load.
- Known typecheck error in `db.ts` line 65 was fixed; typecheck and production build pass.
- Standing constraint from user: additive changes only; never remove or break existing features (offline PWA, IndexedDB, image caching, card/study UI).

## Open questions & assumptions

- Assumed Google Sheets CSV URL never requires auth; proxy fetches server-side with `redirect: 'follow'`.
- Assumed `cards_state` may exceed simple review-state payload since it carries card content; row size limits unverified for very large decks.
- No auth required for profiles; if multi-device conflicts grow, may need richer conflict UI beyond automatic merge.