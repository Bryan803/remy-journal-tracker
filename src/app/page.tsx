import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { loadCalendarRange } from '@/actions/calendar';
import { loadUpcomingPlannerReminderCues } from '@/actions/planner';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { getCalendarVisibleRange, parseCalendarUrlState } from '@/lib/calendar-view';
import { pickRandomItem } from '@/lib/quotes';
import type { Note, Profile, Quote } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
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
  const urlState = await searchParams;
  const calendarState = parseCalendarUrlState(urlState.view, urlState.date, todayKey);
  const selectedDateKey = calendarState.dateKey;
  const calendarRange = getCalendarVisibleRange(calendarState.dateKey, calendarState.view);

  const remindersQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_private', false);

  const [initialCalendarRange, journalResult, notesResult, quotesResult, plannerCues] = await Promise.all([
    loadCalendarRange(calendarRange.startDateKey, calendarRange.endDateKey, {
      timeZone,
      failureThreshold: profile?.calendar_failure_threshold ?? 65,
    }),
    supabase
      .from('journal_entries')
      .select('id')
      .eq('user_id', userId)
      .eq('entry_date', selectedDateKey)
      .maybeSingle(),
    remindersQuery.order('reminder_at'),
    supabase.from('quotes').select('*').eq('user_id', userId).eq('is_enabled', true),
    loadUpcomingPlannerReminderCues(),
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
      hasJournalEntry={Boolean(journalResult.data)}
      reminders={(notesResult.data ?? []) as Note[]}
      dayTasks={selectedDayTasks}
      dateKey={selectedDateKey}
      todayKey={todayKey}
      timeZone={initialCalendarRange.timeZone}
      quote={selectedQuote}
      plannerCues={plannerCues}
    />
  );
}
