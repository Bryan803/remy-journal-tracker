'use server';

import { createClient } from '@/lib/supabase/server';
import { loadCalendarRangeForUser, type CalendarProfileOverride } from '@/lib/calendar-loader';
import type { CalendarRangeData } from '@/lib/calendar-range';

/**
 * The single owner of visible calendar-range data. Each dataset is queried once
 * for the requested range; client views only consume its normalized date keys.
 */
export async function loadCalendarRange(startDateKey: string, endDateKey: string, profileOverride?: CalendarProfileOverride): Promise<CalendarRangeData> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) throw new Error('Unauthorized');

  return loadCalendarRangeForUser({
    supabase,
    userId,
    startDateKey,
    endDateKey,
    profileOverride,
  });
}
