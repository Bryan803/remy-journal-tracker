import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCompletionsForDateKeyRange } from '@/lib/habits/completions';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { addCalendarDays, dateKeyFromDate, endOfCalendarMonth, startOfCalendarMonth } from '@/lib/calendar-date';
import type { Category, DayTask, Habit, HabitCompletion, Note, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

type HabitWithCategory = Habit & { categories: Category | null };

export default async function Home() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const { data: profileData } = await supabase
    .from('profiles')
    .select('timezone, calendar_failure_threshold')
    .eq('id', userId)
    .maybeSingle();
  const profile = profileData as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const calendarStartKey = addCalendarDays(startOfCalendarMonth(todayKey), -7);
  const calendarEndKey = addCalendarDays(endOfCalendarMonth(todayKey), 7);

  const remindersQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_private', false);

  const [habitsResult, completionsResult, journalResult, notesResult, dayTasksResult] = await Promise.all([
    supabase
      .from('habits')
      .select('*, categories (*)')
      .eq('user_id', userId)
      .eq('is_active', true)
      .eq('is_private', false)
      .order('name'),
    getCompletionsForDateKeyRange(userId, calendarStartKey, calendarEndKey),
    supabase
      .from('journal_entries')
      .select('id')
      .eq('user_id', userId)
      .eq('entry_date', todayKey)
      .maybeSingle(),
    remindersQuery.order('reminder_at'),
    supabase.from('day_tasks').select('*').eq('user_id', userId).eq('task_date', todayKey).order('created_at'),
  ]);

  return (
    <HomeDashboard
      userId={userId}
      habits={(habitsResult.data ?? []) as HabitWithCategory[]}
      initialCompletions={(completionsResult.data ?? []) as HabitCompletion[]}
      hasJournalEntry={Boolean(journalResult.data)}
      reminders={(notesResult.data ?? []) as Note[]}
      dayTasks={(dayTasksResult.data ?? []) as DayTask[]}
      dateKey={todayKey}
      timeZone={timeZone}
      calendarFailureThreshold={profile?.calendar_failure_threshold ?? 65}
    />
  );
}
