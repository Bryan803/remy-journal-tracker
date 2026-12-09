import 'server-only';

import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { PLANNER_PREFERENCES_COLUMNS, plannerPreferencesFromRow, type PlannerPreferencesRow } from '@/lib/planner/working-hours';
import type { Profile } from '@/types/database';

/** React memoizes these reads for a render pass, never across requests/users. */
export const getCurrentUserClaims = cache(async () => {
  const supabase = await createClient();
  const result = await supabase.auth.getClaims();
  return result.error ? { ...result, data: null } : result;
});

export const getCurrentProfile = cache(async () => {
  const { data: claims, error } = await getCurrentUserClaims();
  const userId = claims?.claims.sub;
  if (error || !userId) return { data: null, error };
  const supabase = await createClient();
  return loadProfileForUser(supabase, userId);
});

/** Internal only: callers must supply their server-verified subject/client. */
export const loadProfileForUser = cache(async (supabase: Awaited<ReturnType<typeof createClient>>, userId: string) => {
  const result = await supabase.from('profiles')
    .select('timezone, calendar_failure_threshold').eq('id', userId).maybeSingle();
  return { ...result, data: result.data as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null };
});

/** Internal only: callers must supply their server-verified subject/client. Defaults on any read failure. */
export const loadPlannerPreferencesForUser = cache(async (supabase: Awaited<ReturnType<typeof createClient>>, userId: string) => {
  const result = await supabase.from('profiles').select(PLANNER_PREFERENCES_COLUMNS).eq('id', userId).maybeSingle();
  const row = result.error ? null : result.data as PlannerPreferencesRow | null;
  return { data: plannerPreferencesFromRow(row), error: result.error };
});
