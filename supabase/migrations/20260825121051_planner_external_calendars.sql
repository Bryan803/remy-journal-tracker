-- Read-only external calendar connections and bounded event cache.

CREATE TABLE public.planner_external_connections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  account_email TEXT,
  account_name TEXT,
  access_token_ciphertext TEXT NOT NULL,
  refresh_token_ciphertext TEXT,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_external_connections_provider CHECK (provider IN ('google', 'microsoft')),
  CONSTRAINT planner_external_connections_account_id CHECK (char_length(provider_account_id) BETWEEN 1 AND 500),
  CONSTRAINT planner_external_connections_email CHECK (account_email IS NULL OR char_length(account_email) <= 320),
  CONSTRAINT planner_external_connections_name CHECK (account_name IS NULL OR char_length(account_name) <= 200),
  CONSTRAINT planner_external_connections_ciphertext CHECK (
    char_length(access_token_ciphertext) BETWEEN 20 AND 20000
    AND (refresh_token_ciphertext IS NULL OR char_length(refresh_token_ciphertext) BETWEEN 20 AND 20000)
  ),
  CONSTRAINT planner_external_connections_scopes CHECK (cardinality(scopes) <= 40),
  CONSTRAINT planner_external_connections_status CHECK (status IN ('active', 'error', 'revoked')),
  CONSTRAINT planner_external_connections_error CHECK (last_error IS NULL OR char_length(last_error) <= 2000),
  CONSTRAINT planner_external_connections_unique UNIQUE (user_id, provider, provider_account_id)
);
CREATE INDEX planner_external_connections_user_provider
  ON public.planner_external_connections(user_id, provider, created_at);

CREATE TABLE public.planner_external_calendars (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.planner_external_connections(id) ON DELETE CASCADE,
  provider_calendar_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color_token TEXT NOT NULL DEFAULT 'sky',
  provider_color TEXT,
  calendar_timezone TEXT,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_read_only BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_external_calendars_provider_id CHECK (char_length(provider_calendar_id) BETWEEN 1 AND 1000),
  CONSTRAINT planner_external_calendars_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT planner_external_calendars_color CHECK (color_token IN ('sage', 'forest', 'sky', 'blue', 'violet', 'rose', 'amber', 'clay')),
  CONSTRAINT planner_external_calendars_provider_color CHECK (provider_color IS NULL OR char_length(provider_color) <= 100),
  CONSTRAINT planner_external_calendars_timezone CHECK (calendar_timezone IS NULL OR char_length(calendar_timezone) <= 100),
  CONSTRAINT planner_external_calendars_unique UNIQUE (connection_id, provider_calendar_id)
);
CREATE INDEX planner_external_calendars_user_visible
  ON public.planner_external_calendars(user_id, is_visible, connection_id);

CREATE TABLE public.planner_external_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.planner_external_connections(id) ON DELETE CASCADE,
  external_calendar_id UUID NOT NULL REFERENCES public.planner_external_calendars(id) ON DELETE CASCADE,
  provider_event_id TEXT NOT NULL,
  title TEXT NOT NULL,
  is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
  start_at TIMESTAMPTZ,
  end_at TIMESTAMPTZ,
  start_date DATE,
  end_date DATE,
  location TEXT,
  notes TEXT,
  web_url TEXT,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  provider_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_external_events_provider_id CHECK (char_length(provider_event_id) BETWEEN 1 AND 1000),
  CONSTRAINT planner_external_events_title CHECK (char_length(btrim(title)) BETWEEN 1 AND 500),
  CONSTRAINT planner_external_events_time_shape CHECK (
    (is_all_day AND start_at IS NULL AND end_at IS NULL AND start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date)
    OR
    (NOT is_all_day AND start_at IS NOT NULL AND end_at IS NOT NULL AND end_at > start_at AND start_date IS NULL AND end_date IS NULL)
  ),
  CONSTRAINT planner_external_events_location CHECK (location IS NULL OR char_length(location) <= 1000),
  CONSTRAINT planner_external_events_notes CHECK (notes IS NULL OR char_length(notes) <= 20000),
  CONSTRAINT planner_external_events_url CHECK (web_url IS NULL OR (char_length(web_url) <= 4000 AND web_url ~ '^https://')),
  CONSTRAINT planner_external_events_unique UNIQUE (external_calendar_id, provider_event_id)
);
CREATE INDEX planner_external_events_user_timed_range
  ON public.planner_external_events(user_id, start_at, end_at) WHERE NOT is_all_day;
CREATE INDEX planner_external_events_user_all_day_range
  ON public.planner_external_events(user_id, start_date, end_date) WHERE is_all_day;
CREATE INDEX planner_external_events_calendar
  ON public.planner_external_events(external_calendar_id);
CREATE INDEX planner_external_events_connection
  ON public.planner_external_events(connection_id);

ALTER TABLE public.planner_external_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_external_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_external_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own external calendar connections"
  ON public.planner_external_connections FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users manage own external calendars"
  ON public.planner_external_calendars FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.planner_external_connections connection
      WHERE connection.id = planner_external_calendars.connection_id
        AND connection.user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY "Users manage own external events"
  ON public.planner_external_events FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.planner_external_connections connection
      WHERE connection.id = planner_external_events.connection_id
        AND connection.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM public.planner_external_calendars calendar
      WHERE calendar.id = planner_external_events.external_calendar_id
        AND calendar.user_id = (SELECT auth.uid())
        AND calendar.connection_id = planner_external_events.connection_id
    )
  );

CREATE TRIGGER planner_external_connections_updated_at
  BEFORE UPDATE ON public.planner_external_connections
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_external_calendars_updated_at
  BEFORE UPDATE ON public.planner_external_calendars
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_external_events_updated_at
  BEFORE UPDATE ON public.planner_external_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL PRIVILEGES ON public.planner_external_connections,
  public.planner_external_calendars, public.planner_external_events FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.planner_external_connections,
  public.planner_external_calendars, public.planner_external_events TO authenticated;

COMMENT ON TABLE public.planner_external_connections IS
  'Read-only calendar provider accounts. OAuth tokens are encrypted by the application before storage and are excluded from exports.';
COMMENT ON TABLE public.planner_external_events IS
  'Bounded read-only cache refreshed from external provider calendar views.';
