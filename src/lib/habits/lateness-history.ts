import { cache } from 'react';
import type { createClient } from '@/lib/supabase/server';
import type { HabitCompletion } from '@/types/database';
import { selectAllPages } from '@/lib/supabase/paging';
import { habitLatenessHistoryStart } from './lateness';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The user's habit completions from habitLatenessHistoryStart(todayKey) through todayKey (about 67 days), paged
 * past the API row limit: a truncated history would turn done days into false "late" badges. Returns undefined when
 * a read fails so callers show no badges instead of guessing. Read once per render. Callers still filter rows to their visible habits.
 */
export const loadHabitLatenessHistory = cache(async (supabase: ServerSupabaseClient, userId: string, todayKey: string): Promise<HabitCompletion[] | undefined> => {
  const result = await selectAllPages<HabitCompletion>((from, to) => supabase
    .from('habit_completions')
    .select('*, habits!inner(user_id)')
    .eq('habits.user_id', userId)
    .gte('completed_date', habitLatenessHistoryStart(todayKey))
    .lte('completed_date', todayKey)
    .order('completed_date')
    .order('id')
    .range(from, to));
  return result.data ?? undefined;
});
