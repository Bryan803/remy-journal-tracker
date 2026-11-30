import type { createClient } from '@/lib/supabase/server';
import { selectAllPages, type PagedResult } from '@/lib/supabase/paging';
import type { HabitCompletion } from '@/types/database';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export interface StatisticsCompletionsRange {
  userId: string;
  endDateKey: string;
  startDateKey: string;
  includePrivate: boolean;
}

/**
 * The owner's habit completions from startDateKey (the earlier of the previous period's start and the streak history
 * start) through the range end, paged past the API row limit with unique order keys. Consumers narrow to the selected
 * range themselves.
 */
export function loadStatisticsCompletions(supabase: ServerSupabaseClient, range: StatisticsCompletionsRange): Promise<PagedResult<HabitCompletion>> {
  return selectAllPages<HabitCompletion>((from, to) => {
    let query = supabase
      .from('habit_completions')
      .select('*, habits!inner (user_id, is_private)')
      .eq('habits.user_id', range.userId)
      .gte('completed_date', range.startDateKey)
      .lte('completed_date', range.endDateKey);
    if (!range.includePrivate) query = query.eq('habits.is_private', false);
    return query.order('completed_date').order('id').range(from, to);
  });
}

/** Every entry of one habit, newest first, paged past the API row limit with unique order keys. */
export function loadHabitEntryLog(supabase: ServerSupabaseClient, habitId: string): Promise<PagedResult<HabitCompletion>> {
  return selectAllPages<HabitCompletion>((from, to) => supabase.from('habit_completions').select('*').eq('habit_id', habitId)
    .order('completed_date', { ascending: false }).order('id', { ascending: false }).range(from, to));
}
