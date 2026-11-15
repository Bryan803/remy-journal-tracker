// Paged, bounded reads behind the Planner's Late badges. A truncated read would drop skip records or the newest task
// states and turn into false "Late" badges, so both page past the API row limit with unique order keys.
import type { createClient } from '@/lib/supabase/server';
import { habitLatenessHistoryStart } from '@/lib/habits/lateness';
import { selectAllPages, type PagedResult } from '@/lib/supabase/paging';
import type { DayTaskState } from '@/types/database';
import type { PlannerBlockException } from '@/types/planner';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

/** Block exceptions whose original or moved date falls in habitLatenessHistoryStart(today) → today. */
export function loadLatenessBlockExceptions(supabase: ServerSupabaseClient, userId: string, todayKey: string): Promise<PagedResult<PlannerBlockException>> {
  const from = habitLatenessHistoryStart(todayKey);
  return selectAllPages<PlannerBlockException>((start, end) => supabase.from('planner_block_exceptions').select('*').eq('user_id', userId)
    .or(`and(original_date.gte.${from},original_date.lte.${todayKey}),and(moved_date.gte.${from},moved_date.lte.${todayKey})`)
    .order('original_date').order('id').range(start, end));
}

/** Every day-task state on or before throughKey (the app replays the latest state per task). */
export function loadDayTaskStatesThrough(supabase: ServerSupabaseClient, userId: string, throughKey: string): Promise<PagedResult<DayTaskState>> {
  return selectAllPages<DayTaskState>((start, end) => supabase.from('day_task_states').select('*').eq('user_id', userId)
    .lte('state_date', throughKey).order('state_date').order('id').range(start, end));
}
