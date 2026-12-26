import type { createClient } from '@/lib/supabase/server';
import { addCalendarDays } from '@/lib/calendar-date';
import { selectAllPages, type PagedResult } from '@/lib/supabase/paging';
import type { PlannerBlock, PlannerEvent } from '@/types/planner';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Events that can occupy a day of the week. recurrence_until is the start date of the last occurrence (a one-off
 * event's own start date), and an occurrence can run up to 366 days, so the lower bound reaches 366 days before
 * Monday; otherwise multi-day and past-midnight events that started before Monday would be dropped. The wider
 * window can exceed the API row limit, so the read is paged with unique order keys.
 */
export function loadPlannerEventsForWeek(supabase: ServerSupabaseClient, userId: string, startDateKey: string, endDateKey: string): Promise<PagedResult<PlannerEvent>> {
  const lastStartFrom = addCalendarDays(startDateKey, -366);
  return selectAllPages<PlannerEvent>((from, to) => supabase.from('planner_events').select('*').eq('user_id', userId)
    .lte('start_date', endDateKey).or(`recurrence_until.is.null,recurrence_until.gte.${lastStartFrom}`)
    .order('start_date').order('id').range(from, to));
}

const PARENT_IDS_PER_READ = 100;

/**
 * `loaded` plus the parents in `ids` that a date-bounded read left out: a day moved into the week can belong to a
 * series or block that starts after the week or ended long before it. Ids are split so the request URL stays short.
 */
export async function withMissingParents<T extends PlannerEvent | PlannerBlock>(
  supabase: ServerSupabaseClient, table: 'planner_events' | 'planner_blocks', userId: string, loaded: T[], ids: string[],
): Promise<PagedResult<T>> {
  const known = new Set(loaded.map((item) => item.id));
  const missing = [...new Set(ids)].filter((id) => !known.has(id));
  const rows = [...loaded];
  for (let start = 0; start < missing.length; start += PARENT_IDS_PER_READ) {
    const { data, error } = await supabase.from(table).select('*').eq('user_id', userId).in('id', missing.slice(start, start + PARENT_IDS_PER_READ));
    if (error) return { data: null, error };
    rows.push(...(data ?? []) as T[]);
  }
  return { data: rows, error: null };
}
