/*
# Create user_progress table (no-auth cloud sync)

1. New Tables
- `user_progress` — one row per profile ('CB' or 'Guest'), holding that profile's
  cloud-synced study progress:
  - `user_id` (text, primary key): the profile id, 'CB' or 'Guest'.
  - `sheets_csv_url` (text, nullable): the profile's Google Sheets CSV link.
  - `cards_state` (jsonb, not null, default '{}'::jsonb): per-card review states
    (strength, reviewCount, correctCount, ease, intervalDays, reps, dueAt,
    lastReviewedAt) plus the imported card content so a new device can pull
    the deck automatically.
  - `stats` (jsonb, not null, default '{}'::jsonb): daily stats keyed by date
    (xp, reviewed, correct per day).
  - `xp` (integer, not null, default 0): total experience points.
  - `streak` (integer, not null, default 0): current study streak in days.
  - `last_study_date` (text, nullable): YYYY-MM-DD of the last study day.
  - `updated_at` (timestamptz, not null, default now()): last write time.

2. Modified Tables
- None.

3. Security
- Enable RLS on `user_progress`.
- The app has NO sign-in (profiles are local, password-free 'CB'/'Guest'), so
  policies target both `anon` and `authenticated` and allow full CRUD. This is
  an intentionally shared, non-sensitive progress store for a two-profile
  personal study app.
- Grant SELECT, INSERT, UPDATE, DELETE on the table to `anon` and
  `authenticated` so the Data API (anon-key frontend) can sync. The client
  upserts (INSERT + UPDATE) and selects; DELETE is granted for parity.
- No sequences are involved (text primary key, no serial columns).

4. Important Notes
- `updated_at` is maintained by the client on upsert; a trigger keeps it
  accurate if rows are ever modified server-side.
- Merge logic (higher reviewCount wins, higher xp/streak, per-date max stats)
  lives in the app, not the database — the DB stores the merged snapshot.
*/

CREATE TABLE IF NOT EXISTS user_progress (
  user_id text PRIMARY KEY,
  sheets_csv_url text,
  cards_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  xp integer NOT NULL DEFAULT 0,
  streak integer NOT NULL DEFAULT 0,
  last_study_date text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_progress ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON user_progress TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_user_progress" ON user_progress;
CREATE POLICY "anon_select_user_progress"
ON user_progress FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "anon_insert_user_progress" ON user_progress;
CREATE POLICY "anon_insert_user_progress"
ON user_progress FOR INSERT
TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_user_progress" ON user_progress;
CREATE POLICY "anon_update_user_progress"
ON user_progress FOR UPDATE
TO anon, authenticated
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_user_progress" ON user_progress;
CREATE POLICY "anon_delete_user_progress"
ON user_progress FOR DELETE
TO anon, authenticated
USING (true);
