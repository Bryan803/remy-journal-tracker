import { addCalendarDays, dateKeyFromDate, localDayStartUtc, startOfCalendarWeek } from '@/lib/calendar-date';
import { decryptCalendarToken, encryptCalendarToken } from '@/lib/planner/integrations/crypto';
import {
  fetchProviderCalendars,
  fetchProviderEvents,
  providerCalendarColor,
  refreshProviderToken,
  type ProviderIdentity,
  type ProviderTokens,
} from '@/lib/planner/integrations/providers';
import { selectAllPages } from '@/lib/supabase/paging';
import type { Profile } from '@/types/database';
import type { CalendarIntegrationProvider, PlannerExternalCalendar, PlannerExternalConnection } from '@/types/planner';

// The repository's hand-maintained Database shape does not include the generated
// JSON metadata Supabase needs for typed writes. Keep the escape hatch local.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseBoundary = any;
type StoredEvent = { id: string; provider_event_id: string };

function asMessage(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 2000) : 'Calendar sync failed.';
}

function httpsUrl(value: string | null) {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === 'https:' ? url.toString().slice(0, 4000) : null; } catch { return null; }
}

async function activeAccessToken(supabase: SupabaseBoundary, connection: PlannerExternalConnection) {
  const expiresSoon = connection.token_expires_at
    ? Date.parse(connection.token_expires_at) <= Date.now() + 5 * 60_000
    : false;
  if (!expiresSoon) return decryptCalendarToken(connection.access_token_ciphertext);
  if (!connection.refresh_token_ciphertext) throw new Error('Calendar access expired. Reconnect this account.');
  const refreshToken = decryptCalendarToken(connection.refresh_token_ciphertext);
  const tokens = await refreshProviderToken(connection.provider, refreshToken);
  const update = {
    access_token_ciphertext: encryptCalendarToken(tokens.accessToken),
    refresh_token_ciphertext: tokens.refreshToken ? encryptCalendarToken(tokens.refreshToken) : connection.refresh_token_ciphertext,
    token_expires_at: tokens.expiresAt,
    scopes: tokens.scopes,
    status: 'active',
    last_error: null,
  };
  const { error } = await supabase.from('planner_external_connections').update(update).eq('id', connection.id).eq('user_id', connection.user_id);
  if (error) throw error;
  return tokens.accessToken;
}

export async function saveCalendarConnection(
  supabase: SupabaseBoundary,
  userId: string,
  provider: CalendarIntegrationProvider,
  identity: ProviderIdentity,
  tokens: ProviderTokens,
) {
  if (!identity.id || identity.id.length > 500) throw new Error('Calendar provider returned an invalid account identifier.');
  const { data: existing } = await supabase
    .from('planner_external_connections')
    .select('*')
    .eq('user_id', userId)
    .eq('provider', provider)
    .eq('provider_account_id', identity.id)
    .maybeSingle();
  const row = {
    user_id: userId,
    provider,
    provider_account_id: identity.id,
    account_email: identity.email?.slice(0, 320) ?? null,
    account_name: identity.name?.slice(0, 200) ?? null,
    access_token_ciphertext: encryptCalendarToken(tokens.accessToken),
    refresh_token_ciphertext: tokens.refreshToken
      ? encryptCalendarToken(tokens.refreshToken)
      : (existing as PlannerExternalConnection | null)?.refresh_token_ciphertext ?? null,
    token_expires_at: tokens.expiresAt,
    scopes: tokens.scopes,
    status: 'active',
    last_error: null,
  };
  const { data, error } = await supabase
    .from('planner_external_connections')
    .upsert(row, { onConflict: 'user_id,provider,provider_account_id' })
    .select('*')
    .single();
  if (error) throw error;
  return data as PlannerExternalConnection;
}

async function storeCalendarDirectory(
  supabase: SupabaseBoundary,
  connection: PlannerExternalConnection,
  accessToken: string,
) {
  const remote = await fetchProviderCalendars(connection.provider, accessToken);
  if (remote.some((item) => !item.providerCalendarId || item.providerCalendarId.length > 1000)) throw new Error('Calendar provider returned an invalid calendar identifier.');
  const { data: currentData, error: currentError } = await supabase
    .from('planner_external_calendars')
    .select('*')
    .eq('user_id', connection.user_id)
    .eq('connection_id', connection.id);
  if (currentError) throw currentError;
  const current = (currentData ?? []) as PlannerExternalCalendar[];
  const currentByProviderId = new Map(current.map((item) => [item.provider_calendar_id, item]));
  const rows = remote.map((item, index) => {
    const existing = currentByProviderId.get(item.providerCalendarId);
    return {
      user_id: connection.user_id,
      connection_id: connection.id,
      provider_calendar_id: item.providerCalendarId,
      name: item.name.trim().slice(0, 200) || 'Untitled calendar',
      color_token: existing?.color_token ?? providerCalendarColor(connection.provider, index),
      provider_color: item.providerColor,
      calendar_timezone: item.timeZone,
      is_visible: existing?.is_visible ?? item.isVisible,
      is_private: existing?.is_private ?? false,
      is_primary: item.isPrimary,
      is_read_only: true,
    };
  });
  if (rows.length) {
    const { error } = await supabase.from('planner_external_calendars').upsert(rows, { onConflict: 'connection_id,provider_calendar_id' });
    if (error) throw error;
  }
  const remoteIds = new Set(remote.map((item) => item.providerCalendarId));
  const removedIds = current.filter((item) => !remoteIds.has(item.provider_calendar_id)).map((item) => item.id);
  if (removedIds.length) {
    const { error } = await supabase.from('planner_external_calendars').delete().eq('user_id', connection.user_id).in('id', removedIds);
    if (error) throw error;
  }
  const { data, error } = await supabase.from('planner_external_calendars').select('*').eq('user_id', connection.user_id).eq('connection_id', connection.id);
  if (error) throw error;
  return (data ?? []) as PlannerExternalCalendar[];
}

async function replaceCalendarRange(
  supabase: SupabaseBoundary,
  connection: PlannerExternalConnection,
  calendar: PlannerExternalCalendar,
  accessToken: string,
  rangeStart: string,
  rangeEnd: string,
  rangeStartIso: string,
  rangeEndIso: string,
) {
  const events = await fetchProviderEvents(connection.provider, accessToken, calendar.provider_calendar_id, rangeStartIso, rangeEndIso);
  if (events.some((event) => !event.providerEventId || event.providerEventId.length > 1000)) throw new Error('Calendar provider returned an invalid event identifier.');
  const rows = events.map((event) => ({
    user_id: connection.user_id,
    connection_id: connection.id,
    external_calendar_id: calendar.id,
    provider_event_id: event.providerEventId,
    title: event.title.trim().slice(0, 500) || 'Untitled event',
    is_all_day: event.isAllDay,
    start_at: event.startAt,
    end_at: event.endAt,
    start_date: event.startDate,
    end_date: event.endDate,
    location: event.location?.slice(0, 1000) ?? null,
    notes: event.notes?.slice(0, 20000) ?? null,
    web_url: httpsUrl(event.webUrl),
    is_private: event.isPrivate,
    provider_updated_at: event.providerUpdatedAt,
  }));
  for (let offset = 0; offset < rows.length; offset += 500) {
    const { error } = await supabase.from('planner_external_events').upsert(rows.slice(offset, offset + 500), { onConflict: 'external_calendar_id,provider_event_id' });
    if (error) throw error;
  }
  // Stale rows go only after the fresh ones are stored, so a failed sync never empties the range.
  const stored = () => supabase.from('planner_external_events').select('id,provider_event_id')
    .eq('user_id', connection.user_id).eq('external_calendar_id', calendar.id);
  const [timed, allDay] = await Promise.all([
    selectAllPages<StoredEvent>((from, to) => stored().eq('is_all_day', false)
      .lt('start_at', rangeEndIso).gt('end_at', rangeStartIso).order('id').range(from, to)),
    selectAllPages<StoredEvent>((from, to) => stored().eq('is_all_day', true)
      .lte('start_date', rangeEnd).gte('end_date', rangeStart).order('id').range(from, to)),
  ]);
  if (timed.error) throw timed.error;
  if (allDay.error) throw allDay.error;
  const fresh = new Set(events.map((event) => event.providerEventId));
  const staleIds = [...timed.data, ...allDay.data].filter((row) => !fresh.has(row.provider_event_id)).map((row) => row.id);
  for (let offset = 0; offset < staleIds.length; offset += 100) {
    const { error } = await supabase.from('planner_external_events').delete()
      .eq('user_id', connection.user_id).in('id', staleIds.slice(offset, offset + 100));
    if (error) throw error;
  }
}

export async function syncCalendarConnectionData(
  supabase: SupabaseBoundary,
  userId: string,
  connectionId: string,
) {
  const { data, error } = await supabase.from('planner_external_connections').select('*').eq('id', connectionId).eq('user_id', userId).single();
  if (error || !data) throw new Error('Calendar connection was not found.');
  const connection = data as PlannerExternalConnection;
  try {
    const accessToken = await activeAccessToken(supabase, connection);
    const calendars = await storeCalendarDirectory(supabase, connection, accessToken);
    const { data: profileData } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
    const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
    const today = dateKeyFromDate(new Date(), timeZone);
    const rangeStart = addCalendarDays(startOfCalendarWeek(today), -7);
    const rangeEnd = addCalendarDays(rangeStart, 69);
    const rangeStartIso = localDayStartUtc(rangeStart, timeZone);
    const rangeEndIso = localDayStartUtc(addCalendarDays(rangeEnd, 1), timeZone);
    const visible = calendars.filter((calendar) => calendar.is_visible);
    if (visible.length > 50) throw new Error('At most 50 calendars can be refreshed at once. Hide some calendars and retry.');
    for (let offset = 0; offset < visible.length; offset += 4) {
      await Promise.all(visible.slice(offset, offset + 4).map((calendar) => replaceCalendarRange(
        supabase, connection, calendar, accessToken, rangeStart, rangeEnd, rangeStartIso, rangeEndIso,
      )));
    }
    const lastSyncAt = new Date().toISOString();
    const updateResult = await supabase.from('planner_external_connections').update({ status: 'active', last_sync_at: lastSyncAt, last_error: null }).eq('id', connection.id).eq('user_id', userId);
    if (updateResult.error) throw updateResult.error;
    return { calendars: calendars.length, visibleCalendars: visible.length, lastSyncAt };
  } catch (error) {
    await supabase.from('planner_external_connections').update({ status: 'error', last_error: asMessage(error) }).eq('id', connection.id).eq('user_id', userId);
    throw error;
  }
}
