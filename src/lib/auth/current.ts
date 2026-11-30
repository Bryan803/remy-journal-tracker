import 'server-only';

import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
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
