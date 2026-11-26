-- ============================================================================
-- MMU TABULATION SYSTEM — UNIFIED SUPABASE DATABASE SETUP
-- ============================================================================
-- Run this ENTIRE file in your Supabase SQL Editor (https://supabase.com/dashboard)
-- This creates all tables, indexes, RLS policies, functions, triggers, and
-- storage policies needed for the complete tabulation system.
--
-- Prerequisites:
--   1. A fresh Supabase project
--   2. After running this SQL, create a Storage bucket named "photos" (Public)
--      via the Supabase Dashboard → Storage → New Bucket
-- ============================================================================

-- ============================================================================
-- 1. EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- 2. TABLES
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 2.1 judges
-- Stores judge information. Each judge gets a unique URL token for their
-- scoring interface (e.g., /judge/<url_token>).
-- ---------------------------------------------------------------------------
CREATE TABLE judges (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  url_token TEXT UNIQUE NOT NULL,
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 2.2 contestants
-- Stores contestant information. The composite unique constraint (number, sex)
-- allows Male #1 and Female #1 to coexist, but prevents two Male #1 entries.
-- ---------------------------------------------------------------------------
CREATE TABLE contestants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  number INTEGER NOT NULL,
  college TEXT,
  sex TEXT CHECK (sex IN ('Male', 'Female', 'Other')),
  age INTEGER CHECK (age > 0 AND age < 150),
  photo_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  CONSTRAINT contestants_number_sex_unique UNIQUE (number, sex)
);

-- ---------------------------------------------------------------------------
-- 2.3 rounds
-- Competition rounds with ordering and progression configuration.
-- judge_target: expected number of judges for this round
-- max_per_gender: maximum contestants per gender allowed in this round
-- advance_per_gender: how many per gender advance to the next round
-- highlight_per_gender: how many per gender to highlight (e.g., top N)
-- Legacy aliases (participants_per_gender, etc.) are kept for backward compat.
-- ---------------------------------------------------------------------------
CREATE TABLE rounds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  order_index INTEGER UNIQUE,
  judge_target INTEGER,
  max_per_gender INTEGER,
  advance_per_gender INTEGER,
  highlight_per_gender INTEGER,
  -- Legacy aliases for older data compatibility
  participants_per_gender INTEGER,
  advance_participants INTEGER,
  highlight_participants INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 2.4 categories
-- Scoring categories within a round (e.g., Interview 30%, Evening Gown 20%).
-- percentage: the weight this category contributes to the round total.
-- judge_allocation: optional override for how many judges score this category.
-- is_open / is_convention: UI flags for category state.
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id UUID REFERENCES rounds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  percentage DECIMAL(5,2) NOT NULL CHECK (percentage > 0 AND percentage <= 100),
  order_index INTEGER NOT NULL DEFAULT 0,
  judge_allocation INTEGER CHECK (judge_allocation > 0),
  is_open BOOLEAN DEFAULT false,
  is_convention BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

COMMENT ON COLUMN categories.judge_allocation IS 'Override judge count for this specific category. If set, this value is used instead of the round-level judge_target.';
COMMENT ON COLUMN categories.round_id IS 'The round this category belongs to. Categories can be assigned to specific rounds.';

-- ---------------------------------------------------------------------------
-- 2.5 criteria
-- Sub-criteria within a category (e.g., "Communication Skills" max 100 pts).
-- Judges score each criterion individually.
-- ---------------------------------------------------------------------------
CREATE TABLE criteria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  max_points INTEGER NOT NULL CHECK (max_points > 0 AND max_points <= 100),
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 2.6 contestant_scores
-- The dynamic scoring table: one row per (contestant, judge, criterion).
-- This is the NEW scoring system used by judges, leaderboards, and results.
-- ---------------------------------------------------------------------------
CREATE TABLE contestant_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contestant_id UUID NOT NULL REFERENCES contestants(id) ON DELETE CASCADE,
  judge_id UUID NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
  criterion_id UUID NOT NULL REFERENCES criteria(id) ON DELETE CASCADE,
  score DECIMAL(5,2) NOT NULL CHECK (score >= 0),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(contestant_id, judge_id, criterion_id)
);

-- ---------------------------------------------------------------------------
-- 2.7 round_judges (junction table)
-- Assigns judges to specific competition rounds.
-- ---------------------------------------------------------------------------
CREATE TABLE round_judges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id UUID NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  judge_id UUID NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(round_id, judge_id)
);

-- ---------------------------------------------------------------------------
-- 2.8 category_judges (junction table)
-- Assigns judges to specific categories within rounds.
-- This allows different judges to score different categories.
-- ---------------------------------------------------------------------------
CREATE TABLE category_judges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  judge_id UUID NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(category_id, judge_id)
);

-- ---------------------------------------------------------------------------
-- 2.9 settings
-- Key-value store for application settings (is_locked, round_name, etc.).
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  key TEXT UNIQUE NOT NULL,
  value TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Insert default settings
INSERT INTO settings (key, value) VALUES
  ('is_locked', 'false'),
  ('round_name', 'Main Round');

-- ---------------------------------------------------------------------------
-- 2.10 assistance_requests
-- Tracks when judges request technical help during an event.
-- ---------------------------------------------------------------------------
CREATE TABLE assistance_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  judge_id UUID REFERENCES judges(id) ON DELETE CASCADE NOT NULL,
  judge_name TEXT NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'cancelled')),
  requested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  resolved_at TIMESTAMP WITH TIME ZONE,
  resolved_by TEXT,
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

COMMENT ON TABLE assistance_requests IS 'Tracks technical assistance requests from judges during events';
COMMENT ON COLUMN assistance_requests.status IS 'Request status: pending (waiting for help), resolved (help provided), cancelled (judge no longer needs help)';
COMMENT ON COLUMN assistance_requests.requested_at IS 'When the judge clicked the assistance button';
COMMENT ON COLUMN assistance_requests.resolved_at IS 'When event staff marked the request as resolved';
COMMENT ON COLUMN assistance_requests.resolved_by IS 'Name of the staff member who helped';
COMMENT ON COLUMN assistance_requests.notes IS 'Optional notes about the issue and resolution';

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

-- judges
CREATE INDEX idx_judges_token ON judges(url_token);

-- contestants
CREATE INDEX idx_contestants_number ON contestants(number);

-- rounds
CREATE INDEX idx_rounds_order ON rounds(order_index);

-- categories
CREATE INDEX idx_categories_order ON categories(order_index);
CREATE INDEX idx_categories_round ON categories(round_id);

-- criteria
CREATE INDEX idx_criteria_category ON criteria(category_id);
CREATE INDEX idx_criteria_order ON criteria(order_index);

-- contestant_scores
CREATE INDEX idx_contestant_scores_contestant ON contestant_scores(contestant_id);
CREATE INDEX idx_contestant_scores_judge ON contestant_scores(judge_id);
CREATE INDEX idx_contestant_scores_criterion ON contestant_scores(criterion_id);

-- round_judges
CREATE INDEX idx_round_judges_round ON round_judges(round_id);
CREATE INDEX idx_round_judges_judge ON round_judges(judge_id);

-- category_judges
CREATE INDEX idx_category_judges_category ON category_judges(category_id);
CREATE INDEX idx_category_judges_judge ON category_judges(judge_id);

-- assistance_requests
CREATE INDEX idx_assistance_judge ON assistance_requests(judge_id);
CREATE INDEX idx_assistance_status ON assistance_requests(status);
CREATE INDEX idx_assistance_requested_at ON assistance_requests(requested_at DESC);

-- ============================================================================
-- 4. ROW LEVEL SECURITY
-- ============================================================================
-- The app does not use Supabase Auth, so RLS is DISABLED on all tables.
-- This means the anon key has full access. This is intentional for a
-- local/event-based tabulation system.

ALTER TABLE judges ENABLE ROW LEVEL SECURITY;
ALTER TABLE contestants ENABLE ROW LEVEL SECURITY;
ALTER TABLE rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE contestant_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_judges ENABLE ROW LEVEL SECURITY;
ALTER TABLE category_judges ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistance_requests ENABLE ROW LEVEL SECURITY;

-- Policies: Allow all operations for anonymous users (no auth)
CREATE POLICY "Allow all on judges" ON judges FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on contestants" ON contestants FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on rounds" ON rounds FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on categories" ON categories FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on criteria" ON criteria FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on contestant_scores" ON contestant_scores FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on round_judges" ON round_judges FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on category_judges" ON category_judges FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on settings" ON settings FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on assistance_requests" ON assistance_requests FOR ALL USING (true) WITH CHECK (true);

-- ============================================================================
-- 5. FUNCTIONS & TRIGGERS
-- ============================================================================

-- Function: auto-update the updated_at column on row modification
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers for tables with updated_at columns
CREATE TRIGGER update_rounds_updated_at
  BEFORE UPDATE ON rounds
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_categories_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_criteria_updated_at
  BEFORE UPDATE ON criteria
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_contestant_scores_updated_at
  BEFORE UPDATE ON contestant_scores
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_settings_updated_at
  BEFORE UPDATE ON settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- 6. REALTIME
-- ============================================================================
-- Enable realtime for all tables so the app receives live updates.
-- Supabase requires tables to be added to the supabase_realtime publication.

ALTER PUBLICATION supabase_realtime ADD TABLE judges;
ALTER PUBLICATION supabase_realtime ADD TABLE contestants;
ALTER PUBLICATION supabase_realtime ADD TABLE rounds;
ALTER PUBLICATION supabase_realtime ADD TABLE categories;
ALTER PUBLICATION supabase_realtime ADD TABLE criteria;
ALTER PUBLICATION supabase_realtime ADD TABLE contestant_scores;
ALTER PUBLICATION supabase_realtime ADD TABLE round_judges;
ALTER PUBLICATION supabase_realtime ADD TABLE category_judges;
ALTER PUBLICATION supabase_realtime ADD TABLE settings;
ALTER PUBLICATION supabase_realtime ADD TABLE assistance_requests;

-- ============================================================================
-- 7. STORAGE POLICIES (for the "photos" bucket)
-- ============================================================================
-- NOTE: You must FIRST create the bucket manually via the Supabase Dashboard:
--   Dashboard → Storage → New Bucket → Name: "photos" → Public: YES → Create
--
-- THEN run these policies (they will fail if the bucket doesn't exist yet):

-- Allow anyone to upload photos
CREATE POLICY "Allow public uploads to photos bucket"
  ON storage.objects FOR INSERT TO public
  WITH CHECK (bucket_id = 'photos');

-- Allow anyone to view/read photos
CREATE POLICY "Allow public reads from photos bucket"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'photos');

-- Allow updates to existing photos
CREATE POLICY "Allow public updates to photos bucket"
  ON storage.objects FOR UPDATE TO public
  USING (bucket_id = 'photos')
  WITH CHECK (bucket_id = 'photos');

-- Allow deletion of photos
CREATE POLICY "Allow public deletes from photos bucket"
  ON storage.objects FOR DELETE TO public
  USING (bucket_id = 'photos');

-- ============================================================================
-- SETUP COMPLETE!
-- ============================================================================
-- Next steps:
--   1. Create storage bucket "photos" (Public) in Supabase Dashboard → Storage
--   2. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file
--   3. Run: npm install
--   4. Run: npm run dev
--   5. Navigate to http://localhost:5173/admin
-- ============================================================================
