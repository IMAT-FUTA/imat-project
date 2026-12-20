-- Member cohorts (20261220): a member belongs to an intake cycle so a
-- cycle can group its set for send-off and handover. Run this in the
-- Supabase SQL Editor (project tgbfpzdidorqpkwnogjh), then confirm —
-- the intake page reads this column, so the code push follows the SQL.
ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS intake_cycle_id UUID REFERENCES intake_cycles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS users_intake_cycle_id_idx ON users(intake_cycle_id);
