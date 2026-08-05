-- Reusable journal text snippets. Applying a template always copies its content;
-- existing journal entries remain independent snapshots.
CREATE TABLE public.journal_templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description TEXT,
  content TEXT NOT NULL DEFAULT '',
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_journal_templates_user_updated
  ON public.journal_templates(user_id, updated_at DESC);
CREATE UNIQUE INDEX journal_templates_one_default_per_user
  ON public.journal_templates(user_id) WHERE is_default;

CREATE OR REPLACE FUNCTION public.keep_one_journal_template_default()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.journal_templates
      SET is_default = FALSE
      WHERE user_id = NEW.user_id
        AND id IS DISTINCT FROM NEW.id
        AND is_default;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER journal_templates_keep_one_default
  BEFORE INSERT OR UPDATE OF is_default ON public.journal_templates
  FOR EACH ROW EXECUTE FUNCTION public.keep_one_journal_template_default();

CREATE TRIGGER update_journal_templates_updated_at
  BEFORE UPDATE ON public.journal_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE public.journal_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own journal templates"
  ON public.journal_templates FOR SELECT
  USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can create their own journal templates"
  ON public.journal_templates FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can update their own journal templates"
  ON public.journal_templates FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete their own journal templates"
  ON public.journal_templates FOR DELETE
  USING ((select auth.uid()) = user_id);
