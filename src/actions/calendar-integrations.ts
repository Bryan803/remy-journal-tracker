'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { calendarProviderConfigured } from '@/lib/planner/integrations/providers';
import { syncCalendarConnectionData } from '@/lib/planner/integrations/service';
import { PLANNER_COLOR_TOKENS } from '@/lib/planner/validation';
import type { PlannerActionResult } from '@/actions/planner';
import type { PlannerColorToken, PlannerExternalCalendar, PlannerExternalConnectionSummary, PlannerIntegrationSettings } from '@/types/planner';

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (error || !userId) throw new Error('Unauthorized');
  return { supabase: supabase as any, userId };
}

function failure<T>(error: unknown): PlannerActionResult<T> {
  return { data: null, error: error instanceof Error ? error.message : 'Something went wrong.' };
}

function refreshCalendarViews() {
  revalidatePath('/settings/planner');
  revalidatePath('/planner');
  revalidatePath('/');
}

export async function loadCalendarIntegrationSettings(): Promise<PlannerIntegrationSettings> {
  const { supabase, userId } = await authenticatedClient();
  const [connectionsResult, calendarsResult] = await Promise.all([
    supabase.from('planner_external_connections')
      .select('id,user_id,provider,provider_account_id,account_email,account_name,token_expires_at,scopes,status,last_sync_at,last_error,created_at,updated_at')
      .eq('user_id', userId).order('created_at'),
    supabase.from('planner_external_calendars').select('*').eq('user_id', userId).order('is_primary', { ascending: false }).order('name'),
  ]);
  if (connectionsResult.error) throw new Error(connectionsResult.error.message);
  if (calendarsResult.error) throw new Error(calendarsResult.error.message);
  return {
    configuredProviders: { google: calendarProviderConfigured('google'), microsoft: calendarProviderConfigured('microsoft') },
    connections: (connectionsResult.data ?? []) as PlannerExternalConnectionSummary[],
    calendars: (calendarsResult.data ?? []) as PlannerExternalCalendar[],
  };
}

export async function syncCalendarConnection(connectionId: string): Promise<PlannerActionResult<{ calendars: number; visibleCalendars: number; lastSyncAt: string }>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const data = await syncCalendarConnectionData(supabase, userId, connectionId);
    refreshCalendarViews();
    return { data, error: null };
  } catch (error) { return failure(error); }
}

export async function updateExternalCalendar(
  calendarId: string,
  input: { isVisible: boolean; isPrivate: boolean; colorToken: PlannerColorToken },
): Promise<PlannerActionResult<PlannerExternalCalendar>> {
  try {
    if (!PLANNER_COLOR_TOKENS.includes(input.colorToken)) throw new Error('Choose an approved calendar color.');
    const { supabase, userId } = await authenticatedClient();
    const { data, error } = await supabase.from('planner_external_calendars').update({
      is_visible: Boolean(input.isVisible), is_private: Boolean(input.isPrivate), color_token: input.colorToken,
    }).eq('id', calendarId).eq('user_id', userId).select('*').single();
    if (error) throw error;
    refreshCalendarViews();
    return { data: data as PlannerExternalCalendar, error: null };
  } catch (error) { return failure(error); }
}

export async function disconnectCalendarConnection(connectionId: string): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { error } = await supabase.from('planner_external_connections').delete().eq('id', connectionId).eq('user_id', userId);
    if (error) throw error;
    refreshCalendarViews();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}
