import { addCalendarDays, assertDateKey } from '@/lib/calendar-date';
import type { createClient } from '@/lib/supabase/server';
import { selectAllPages } from '@/lib/supabase/paging';
import type { UserBreak } from '@/types/database';
import { breakDaySet } from './index';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * How far back loaders read breaks: a daily streak scans 365 days and a weekly one aligns to Monday, so 400 days
 * covers every streak and lateness window the app computes (older breaks no longer change any count shown).
 */
export const BREAK_LOOKBACK_DAYS = 400;

export function breakLookbackStart(todayKey: string): string {
  return addCalendarDays(todayKey, -BREAK_LOOKBACK_DAYS);
}

export interface LoadedBreaks {
  breaks: UserBreak[];
  /** Break day keys inside [startDateKey, endDateKey]. */
  days: Set<string>;
  error?: string;
}

/**
 * The user's breaks overlapping [startDateKey, endDateKey] (owner-scoped, paged). A failed read returns no breaks,
 * so days behave as they did before breaks existed rather than failing the whole page.
 */
export async function loadUserBreaks(supabase: ServerSupabaseClient, userId: string, startDateKey: string, endDateKey: string): Promise<LoadedBreaks> {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  const result = await selectAllPages<UserBreak>((from, to) => supabase
    .from('user_breaks')
    .select('*')
    .eq('user_id', userId)
    .lte('start_date', endDateKey)
    .gte('end_date', startDateKey)
    .order('start_date')
    .order('id')
    .range(from, to));
  if (result.error) return { breaks: [], days: new Set(), error: result.error.message };
  return { breaks: result.data, days: breakDaySet(result.data, startDateKey, endDateKey) };
}
