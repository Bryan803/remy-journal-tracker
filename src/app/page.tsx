import { redirect } from 'next/navigation';
import { addDays, endOfMonth, startOfMonth, subDays } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { getCompletionsForDateRange } from '@/lib/habits/completions';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { Category, DayTask, Habit, HabitCompletion, Note } from '@/types/database';

export const dynamic = 'force-dynamic';

type HabitWithCategory = Habit & { categories: Category | null };

export default async function Home() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const now = new Date();
  const calendarStart = subDays(startOfMonth(now), 7);
  const calendarEnd = addDays(endOfMonth(now), 7);

  const remindersQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_private', false);

  const [habitsResult, completionsResult, journalResult, notesResult, dayTasksResult, profileResult] = await Promise.all([
    supabase
      .from('habits')
      .select('*, categories (*)')
      .eq('user_id', userId)
      .eq('is_active', true)
      .eq('is_private', false)
      .order('name'),
    getCompletionsForDateRange(userId, calendarStart, calendarEnd),
    supabase
      .from('journal_entries')
      .select('id')
      .eq('user_id', userId)
      .eq('entry_date', now.toISOString().slice(0, 10))
      .maybeSingle(),
    remindersQuery.order('reminder_at'),
    supabase.from('day_tasks').select('*').eq('user_id', userId).eq('task_date', now.toISOString().slice(0, 10)).order('created_at'),
    supabase.from('profiles').select('calendar_failure_threshold').eq('id', userId).maybeSingle(),
  ]);

  return (
    <HomeDashboard
      userId={userId}
      habits={(habitsResult.data ?? []) as HabitWithCategory[]}
      initialCompletions={(completionsResult.data ?? []) as HabitCompletion[]}
      hasJournalEntry={Boolean(journalResult.data)}
      reminders={(notesResult.data ?? []) as Note[]}
      dayTasks={(dayTasksResult.data ?? []) as DayTask[]}
      calendarFailureThreshold={(profileResult.data as unknown as { calendar_failure_threshold: number } | null)?.calendar_failure_threshold ?? 65}
    />
  );
}
