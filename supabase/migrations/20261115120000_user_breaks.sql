-- Break days: inclusive local date ranges (in the profile time zone) on which
-- habits are not due and days do not count against the user. Overlap between a
-- user's breaks is rejected by the application (server actions).
CREATE TABLE public.user_breaks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  label TEXT CHECK (label IS NULL OR char_length(label) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_breaks_end_after_start CHECK (end_date >= start_date),
  CONSTRAINT user_breaks_max_length CHECK (end_date - start_date <= 365)
);

CREATE INDEX idx_user_breaks_user_start
  ON public.user_breaks(user_id, start_date);

CREATE TRIGGER update_user_breaks_updated_at
  BEFORE UPDATE ON public.user_breaks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE public.user_breaks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own breaks"
  ON public.user_breaks FOR SELECT
  USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can create their own breaks"
  ON public.user_breaks FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can update their own breaks"
  ON public.user_breaks FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete their own breaks"
  ON public.user_breaks FOR DELETE
  USING ((select auth.uid()) = user_id);
