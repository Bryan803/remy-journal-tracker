-- Web Push: per-user subscriptions + a delivery ledger for one-shot reminder dedupe.

CREATE TABLE public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  UNIQUE (user_id, endpoint)
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own push subscriptions"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

REVOKE ALL PRIVILEGES ON public.push_subscriptions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

COMMENT ON TABLE public.push_subscriptions IS
  'Browser Web Push subscriptions (one per device endpoint) used to deliver OS-level planner reminders.';

CREATE TABLE public.reminder_deliveries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  occurrence_key TEXT NOT NULL,
  offset_minutes INTEGER NOT NULL,
  fire_at TIMESTAMPTZ NOT NULL,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, occurrence_key, offset_minutes, fire_at)
);

CREATE INDEX reminder_deliveries_user_fire_idx ON public.reminder_deliveries (user_id, fire_at);

ALTER TABLE public.reminder_deliveries ENABLE ROW LEVEL SECURITY;

-- The send-reminders Edge Function writes with the service role (bypasses RLS). RLS is still
-- enabled with an owner-only SELECT policy so nothing leaks through the client API, and no
-- anon/authenticated write grants exist.
CREATE POLICY "Users can read their own reminder deliveries"
  ON public.reminder_deliveries FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL PRIVILEGES ON public.reminder_deliveries FROM anon, authenticated;
GRANT SELECT ON public.reminder_deliveries TO authenticated;

COMMENT ON TABLE public.reminder_deliveries IS
  'Dedupe ledger for pushed planner reminders (one row per user+occurrence+offset+fireAt). The Edge Function prunes rows older than ~14 days each run.';
