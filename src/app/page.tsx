import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { loadUpcomingPlannerReminderCues } from '@/actions/planner';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { loadCalendarRangeForUser } from '@/lib/calendar-loader';
import { getCalendarVisibleRange, parseCalendarUrlState } from '@/lib/calendar-view';
import { pickRandomItem } from '@/lib/quotes';
import type { Note, Profile, Quote, Task } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const [profileResult, urlState] = await Promise.all([
    supabase
      .from('profiles')
      .select('timezone, calendar_failure_threshold')
      .eq('id', userId)
      .maybeSingle(),
    searchParams,
  ]);
  const profileData = profileResult.data;
  const profile = profileData as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const calendarState = parseCalendarUrlState(urlState.view, urlState.date, todayKey);
  const selectedDateKey = calendarState.dateKey;
  const calendarRange = getCalendarVisibleRange(calendarState.dateKey, calendarState.view);

  const remindersQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_private', false);

  const [initialCalendarRange, notesResult, quotesResult, plannerCues, tasksResult] = await Promise.all([
    loadCalendarRangeForUser({
      supabase,
      userId,
      startDateKey: calendarRange.startDateKey,
      endDateKey: calendarRange.endDateKey,
      profileOverride: {
        timeZone,
        failureThreshold: profile?.calendar_failure_threshold ?? 65,
      },
    }),
    remindersQuery.order('reminder_at'),
    supabase.from('quotes').select('*').eq('user_id', userId).eq('is_enabled', true),
    loadUpcomingPlannerReminderCues(),
    supabase.from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at').limit(3),
  ]);

  const selectedDayTasks = initialCalendarRange.signalsByDate[selectedDateKey]?.assignedTasks ?? [];
  const enabledQuotes = (quotesResult.data ?? []) as Quote[];
  const selectedQuote = pickRandomItem(enabledQuotes);

  return (
    <HomeDashboard
      key={selectedDateKey}
      userId={userId}
      habits={initialCalendarRange.habits}
      initialCompletions={initialCalendarRange.completions}
      initialCalendarRange={initialCalendarRange}
      hasJournalEntry={Boolean(initialCalendarRange.signalsByDate[selectedDateKey]?.hasJournal)}
      reminders={(notesResult.data ?? []) as Note[]}
      dayTasks={selectedDayTasks}
      dateKey={selectedDateKey}
      todayKey={todayKey}
      timeZone={initialCalendarRange.timeZone}
      quote={selectedQuote}
      plannerCues={plannerCues}
      backlogTasks={(tasksResult.data ?? []) as Task[]}
    />
  );
}
