import type { createClient } from '@/lib/supabase/server';
import { addCalendarDays } from '@/lib/calendar-date';
import { selectAllPages, type PagedResult } from '@/lib/supabase/paging';
import type { PlannerEvent } from '@/types/planner';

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
