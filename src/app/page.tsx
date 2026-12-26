import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { DayRollover } from '@/components/layout/useDayRollover';
import { activeBreak } from '@/lib/breaks';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { loadCalendarRangeForUser } from '@/lib/calendar-loader';
import { getCalendarVisibleRange, parseCalendarUrlState } from '@/lib/calendar-view';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { loadHomeReminders } from '@/lib/notes/home';
import { loadUpcomingPlannerReminderCuesForUser } from '@/lib/planner/load-week';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { pickRandomItem } from '@/lib/quotes';
import { loadHomeListTasks } from '@/lib/tasks/load';
import type { Note, Profile, Quote } from '@/types/database';

export const dynamic = 'force-dynamic';

async function Home({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const [supabase, { data: claimsData }, profileResult, urlState, includePrivate] = await Promise.all([
    createClient(), getCurrentUserClaims(), getCurrentProfile(), searchParams, isPrivacyUnlocked(),
  ]);
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const profileData = profileResult.data;
  const profile = profileData as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const calendarState = parseCalendarUrlState(urlState.view, urlState.date, todayKey);
  const selectedDateKey = calendarState.dateKey;
  const calendarRange = getCalendarVisibleRange(calendarState.dateKey, calendarState.view);

  const [initialCalendarRange, notesResult, quotesResult, plannerCues, listTasks, lateHistoryRows, lookbackBreaks] = await Promise.all([
    loadCalendarRangeForUser({
      supabase,
      userId,
      startDateKey: calendarRange.startDateKey,
      endDateKey: calendarRange.endDateKey,
      profileOverride: {
        timeZone,
        failureThreshold: profile?.calendar_failure_threshold ?? 65,
      },
      includePrivateOverride: includePrivate,
    }),
    loadHomeReminders(supabase, userId),
    supabase.from('quotes').select('*').eq('user_id', userId).eq('is_enabled', true),
    loadUpcomingPlannerReminderCuesForUser({ supabase, userId, timeZone, includePrivate }, new Date()),
    // The first open tasks for the Home tasks card (bounded); a failed read is flagged on the card rather than breaking Home.
    loadHomeListTasks(supabase, userId, todayKey).then(
      (tasks) => ({ tasks, error: false }),
      (error: unknown) => { console.error('Home tasks load failed', error); return { tasks: [], error: true }; },
    ),
    // Bounded habit history for missed-habit badges: the lookback's Monday week through today.
    loadHabitLatenessHistory(supabase, userId, todayKey),
    // Break days from the lateness lookback through today (late badges, the On break card); the calendar range
    // carries the visible range's own break days.
    loadUserBreaks(supabase, userId, breakLookbackStart(todayKey), todayKey),
  ]);
  const currentBreak = activeBreak(lookbackBreaks.breaks, todayKey);

  const selectedDayTasks = initialCalendarRange.signalsByDate[selectedDateKey]?.assignedTasks ?? [];
  const enabledQuotes = (quotesResult.data ?? []) as Quote[];
  const selectedQuote = pickRandomItem(enabledQuotes);
  // Same privacy filter as the calendar loader: only completions of habits it returned. A failed read shows no badges.
  const visibleHabitIds = new Set(initialCalendarRange.habits.map((habit) => habit.id));
  const lateHistory = lateHistoryRows?.filter((completion) => visibleHabitIds.has(completion.habit_id));

  return (
    <>
      <DayRollover todayKey={todayKey} timeZone={timeZone} />
      <HomeDashboard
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
        listTasks={listTasks.tasks}
        listTasksError={listTasks.error}
        lateHistory={lateHistory}
        activeBreak={currentBreak && { id: currentBreak.id, start_date: currentBreak.start_date, end_date: currentBreak.end_date, label: currentBreak.label }}
        breakDays={[...lookbackBreaks.days]}
      />
    </>
  );
}

export default withServerTimingPage('page:/', Home);
