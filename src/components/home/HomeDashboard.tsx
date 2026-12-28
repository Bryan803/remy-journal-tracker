'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { HOME_REMINDER_LIMIT } from '@/lib/notes/home';
import { HabitCalendar } from '@/components/calendar';
import { useCalendarSession } from '@/components/calendar/useCalendarSession';
import { TodayHabitList } from '@/components/habits';
import { useHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { useCarriedHabitRows } from '@/components/habits/useCarriedHabitRows';
import { Button, Card, ConfirmModal, LateBadge, buttonClass, useToast } from '@/components/ui';
import { endBreakToday } from '@/actions/breaks';
import { DayTaskList } from '@/components/day-tasks';
import { HomeTasksCard } from '@/components/home/HomeTasksCard';
import { ReminderCueStrip } from '@/components/planner/ReminderCueStrip';
import { getHabitDayScore } from '@/lib/habits/schedule-rules';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { addCalendarDays, dateKeyFromTimestamp, formatCalendarDateKey } from '@/lib/calendar-date';
import { useHomeBreakControls } from './useHomeBreakControls';
import { breakDaySet, breakAwareDaysLate } from '@/lib/breaks';
import { reminderWhenLabel } from '@/lib/notes/display';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { ListTask } from '@/lib/tasks/list';
import type { Category, DayTask, Habit, HabitCompletion, Note, Quote, UserBreak } from '@/types/database';
import type { PlannerReminderCue } from '@/types/planner';
import { strokeIcon } from '@/components/ui/strokeIcon';

const PencilIcon = strokeIcon('m16.862 4.487 1.65-1.65a2.12 2.12 0 0 1 3 3l-1.65 1.65M16.862 4.487 8.25 13.1m8.612-8.613 3 3M8.25 13.1l-4.1 1.1 1.1-4.1m3 3 8.612 8.613');

type HabitWithCategory = Habit & { categories?: Category | null };

interface HomeDashboardProps {
  userId: string;
  habits: HabitWithCategory[];
  initialCompletions: HabitCompletion[];
  initialCalendarRange: CalendarRangeData;
  hasJournalEntry: boolean;
  reminders: Note[];
  dayTasks: DayTask[];
  dateKey: string;
  todayKey: string;
  timeZone: string;
  quote?: Pick<Quote, 'excerpt' | 'author' | 'source'> | null;
  plannerCues?: PlannerReminderCue[];
  /** The Tasks list (items and linked day task applied), for the Home tasks card. */
  listTasks?: ListTask[];
  /** The tasks read failed: the card says so instead of "No open tasks." */
  listTasksError?: boolean;
  lateHistory?: HabitCompletion[];
  /** The break that includes today, if any (shows the On break card). */
  activeBreak?: Pick<UserBreak, 'id' | 'start_date' | 'end_date' | 'label'> | null;
  /** Break days from the lateness lookback through today; the calendar range adds the visible range's own. */
  breakDays?: readonly string[];
}

type ActiveBreak = NonNullable<HomeDashboardProps['activeBreak']>;

export function HomeDashboard({
  userId,
  initialCompletions,
  initialCalendarRange,
  hasJournalEntry,
  reminders,
  dayTasks,
  dateKey,
  todayKey,
  timeZone,
  quote: initialQuote,
  plannerCues = [],
  listTasks = [],
  listTasksError = false,
  lateHistory,
  activeBreak = null,
  breakDays,
}: HomeDashboardProps) {
  // Habit ticks are shown from this store; their saves skip revalidation so Home is not re-rendered by each one.
  const { store: completionStore, completions } = useHabitCompletionStore(initialCompletions, undefined, { deferViewRefresh: true });
  const [homeDayTasks, setHomeDayTasks] = useState(dayTasks);
  const [activeDate, setActiveDate] = useState(dateKey);
  const [homeRange, setHomeRange] = useState(initialCalendarRange);
  const [carryoverTasks, setCarryoverTasks] = useState(initialCalendarRange.signalsByDate[dateKey]?.carryoverTasks ?? []);
  const [calendarRefreshKey, setCalendarRefreshKey] = useState(0);
  const [currentBreak, setCurrentBreak] = useState<ActiveBreak | null>(activeBreak);
  const [lookbackBreakDays, setLookbackBreakDays] = useState<readonly string[]>(breakDays ?? []);
  // Both layouts stay mounted: their calendars share one selected day, view and set of loaded ranges.
  const calendarSession = useCalendarSession(initialCalendarRange, todayKey);
  const urlDay = calendarSession.url.dateKey;
  // Server actions revalidate Home and deliver fresh props (e.g. ticking a later-day list task from the Tasks card
  // moves its day task onto today). Adopt them when their content changes, for the day they describe; props rebuilt
  // with the same content (any other refresh of Home) keep local edits. DayTaskList follows its `initialTasks` by
  // identity, so it only resyncs when these lists are replaced here.
  const serverCarryover = initialCalendarRange.signalsByDate[dateKey]?.carryoverTasks;
  const dayTasksContent = useMemo(() => JSON.stringify(dayTasks), [dayTasks]);
  const carryoverContent = useMemo(() => JSON.stringify(serverCarryover ?? []), [serverCarryover]);
  const breakContent = JSON.stringify([activeBreak, breakDays ?? []]);
  const [seen, setSeen] = useState({ dateKey, urlDay, range: initialCalendarRange, dayTasksContent, carryoverContent, breakContent });
  if (seen.dateKey !== dateKey || seen.urlDay !== urlDay || seen.range !== initialCalendarRange || seen.dayTasksContent !== dayTasksContent || seen.carryoverContent !== carryoverContent || seen.breakContent !== breakContent) {
    setSeen({ dateKey, urlDay, range: initialCalendarRange, dayTasksContent, carryoverContent, breakContent });
    // The page now describes another day: the new today, or a link to a date. While the URL names a different day,
    // the user has already picked again and these props are behind.
    const dayChanged = urlDay === dateKey && (seen.dateKey !== dateKey || (seen.urlDay !== urlDay && activeDate !== dateKey));
    const shownDate = dayChanged ? dateKey : activeDate;
    if (dayChanged) {
      setActiveDate(dateKey);
      calendarSession.setSelection(calendarSession.url);
    }
    if ((dayChanged || seen.range !== initialCalendarRange) && initialCalendarRange.startDateKey <= shownDate && initialCalendarRange.endDateKey >= shownDate) setHomeRange(initialCalendarRange);
    if (shownDate === dateKey) {
      if (dayChanged || seen.dayTasksContent !== dayTasksContent) setHomeDayTasks(dayTasks);
      if (dayChanged || seen.carryoverContent !== carryoverContent) setCarryoverTasks(serverCarryover ?? []);
    }
    if (seen.breakContent !== breakContent) {
      setCurrentBreak(activeBreak);
      setLookbackBreakDays(breakDays ?? []);
    }
  }
  const homeBreakDays = useMemo(
    () => [...new Set([...lookbackBreakDays, ...(homeRange.breakDays ?? [])])].sort(),
    [lookbackBreakDays, homeRange.breakDays]
  );
  const breakSet = useMemo(() => new Set(homeBreakDays), [homeBreakDays]);
  const onBreakDay = breakSet.has(activeDate);
  const breakControls = useHomeBreakControls({
    day: activeDate, onBreak: onBreakDay,
    covering: homeRange.breaks?.find((item) => item.start_date <= activeDate && item.end_date >= activeDate)
      ?? (currentBreak && currentBreak.start_date <= activeDate && currentBreak.end_date >= activeDate ? currentBreak : undefined),
    onChanged: (before, after) => {
      const replaceDays = (days: readonly string[], start: string, end: string) => {
        const removed = breakDaySet(before, start, end);
        return [...new Set([...days.filter((day) => !removed.has(day)), ...breakDaySet(after, start, end)])].sort();
      };
      setLookbackBreakDays((days) => replaceDays(days, addCalendarDays(todayKey, -400), todayKey));
      setHomeRange((range) => ({
        ...range,
        breakDays: replaceDays(range.breakDays ?? [], range.startDateKey, range.endDateKey),
        breaks: [...(range.breaks ?? []).filter((item) => !before.some((old) => old.id === item.id)), ...after],
      }));
      setCurrentBreak((current) => after.find((item) => item.start_date <= todayKey && item.end_date >= todayKey)
        ?? (current && !before.some((item) => item.id === current.id) ? current : null));
      setCalendarRefreshKey((value) => value + 1);
    },
  });

  // Ending a break frees today onward; drop those days locally while the calendar reloads from the server.
  const handleBreakEnded = (ended: ActiveBreak) => {
    const freed = (day: string) => day < todayKey || day > ended.end_date;
    setCurrentBreak(null);
    setLookbackBreakDays((days) => days.filter(freed));
    setHomeRange((range) => ({ ...range, breakDays: range.breakDays?.filter(freed), breaks: range.breaks?.flatMap((item) => item.id !== ended.id ? [item] : item.start_date < todayKey ? [{ ...item, end_date: addCalendarDays(todayKey, -1) }] : []) }));
    setCalendarRefreshKey((value) => value + 1);
    // The card (and the button that opened its confirm) is gone: land on today's habits, now due again.
    // Done in an effect after the card has unmounted (see below), so the closing confirm's focus return to the
    // vanished opener can't run after it and drop focus on <body>.
    focusHabitsAfterBreak.current = true;
  };
  const focusHabitsAfterBreak = useRef(false);
  useEffect(() => {
    if (currentBreak || !focusHabitsAfterBreak.current) return;
    focusHabitsAfterBreak.current = false;
    const focusHeading = () => {
      // The habits card renders in both layouts; focus the one that is displayed.
      const headings = Array.from(document.querySelectorAll<HTMLElement>('[data-home-habits-heading]'));
      (headings.find((heading) => heading.getClientRects().length > 0) ?? headings[0])?.focus();
    };
    focusHeading();
    // A dialog closing in the same commit may still move focus; settle once more on the next frame if it was lost.
    const frame = requestAnimationFrame(() => { if (document.activeElement === document.body || !document.activeElement) focusHeading(); });
    return () => cancelAnimationFrame(frame);
  }, [currentBreak, calendarRefreshKey]);
  const isToday = activeDate === todayKey;
  const selectedDateLabel = formatCalendarDateKey(activeDate, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const selectedHasJournal = homeRange.signalsByDate[activeDate]?.hasJournal ?? (activeDate === dateKey && hasJournalEntry);
  const dayScores = useMemo(
    () => {
      const byHabit = new Map(completions.filter((completion) => completion.completed_date === activeDate).map((completion) => [completion.habit_id, completion]));
      return homeRange.habits.map((habit) => getHabitDayScore(habit, byHabit.get(habit.id), activeDate, timeZone, breakSet));
    },
    [homeRange.habits, activeDate, timeZone, breakSet, completions]
  );
  // A carried row (a carry-over habit's missed day, today only) is one more item to do today.
  const carriedRows = useCarriedHabitRows({ habits: homeRange.habits, lateHistory, completions, viewedDateKey: activeDate, todayKey, timeZone, breakSet });
  const dueCount = dayScores.filter((score) => score.scheduled).length + carriedRows.length;
  const completedToday = useMemo(() => {
    const completionByKey = new Map(completions.map((completion) => [`${completion.habit_id}:${completion.completed_date}`, completion]));
    const habitById = new Map(homeRange.habits.map((habit) => [habit.id, habit]));
    const doneDue = dayScores.filter((score) => score.completed).length;
    const doneCarried = carriedRows.filter((row) => {
      const habit = habitById.get(row.habitId);
      return habit && isHabitCompletionComplete(habit, completionByKey.get(`${row.habitId}:${row.dateKey}`));
    }).length;
    return doneDue + doneCarried;
  }, [dayScores, carriedRows, completions, homeRange.habits]);

  const completionLabel = onBreakDay
    ? `On break${completedToday > 0 ? ` · ${completedToday} done` : ''}`
    : dueCount === 0
      ? 'A slow day, by design'
      : `${completedToday} of ${dueCount} habits complete`;
  const welcomeMessage = [
    'Make a little room for yourself today.',
    'Small steps still make a day feel like yours.',
    'A gentle rhythm is enough for today.',
    'Leave a little space for what matters.',
  ][Number(todayKey.slice(8)) % 4];

  // The hero title is the day's quote when there is one; otherwise the welcome line. A quote also
  // shows a caption (author/source) and, when long, a Show more toggle that releases the clamp.
  const [quote] = useState(initialQuote);
  const heroQuote = quote?.excerpt ? quote : null;
  const [quoteExpanded, setQuoteExpanded] = useState(false);
  const heroText = heroQuote ? heroQuote.excerpt : isToday ? welcomeMessage : 'A clear view of this day.';
  const heroCanClamp = Boolean(heroQuote && heroText.length > 120);
  const heroClamp = heroCanClamp && !quoteExpanded;
  const heroCaption = heroQuote ? [heroQuote.author, heroQuote.source].filter(Boolean).join(', ') : '';

  // One-day tasks collapse to a single line once every one is complete.
  const oneDayDone = homeDayTasks.length > 0 && homeDayTasks.every((task) => Boolean(task.completed_at) || task.current_value != null && task.target_value != null && task.current_value >= task.target_value);
  const [oneDayExpanded, setOneDayExpanded] = useState(false);

  const reminderCards = (reminders.length > 0 || plannerCues.length > 0) ? (
    <>
      {plannerCues.length > 0 && <ReminderCueStrip cues={plannerCues} openHref={`/planner?date=${activeDate}&orientation=vertical`} headingId="home-reminder-cues-heading" />}
      {reminders.length > 0 && <RemindersCard reminders={reminders} asOfDate={activeDate} todayKey={todayKey} timeZone={timeZone} breakDays={breakSet} />}
    </>
  ) : null;

  const habitsCard = (
    <Card padding="lg">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3 px-1">
        <h2 data-home-habits-heading="" tabIndex={-1} className="text-lg font-semibold text-[var(--card-foreground)] focus:outline-none">Today’s habits</h2>
        {onBreakDay ? (
          <span className="rounded-full bg-[var(--secondary)] px-2.5 py-1 text-xs font-semibold text-[var(--muted-foreground)]">{completionLabel}</span>
        ) : (
          <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success)] tabular-nums">
            {dueCount === 0 ? 'Open day' : `${completedToday}/${dueCount}`}
          </span>
        )}
      </div>
      <TodayHabitList
        showBreakLine={!currentBreak}
        key={activeDate}
        habits={homeRange.habits as HabitWithCategory[]}
        completions={completions}
        dateKey={activeDate}
        todayKey={todayKey}
        timeZone={timeZone}
        userId={userId}
        lateHistory={lateHistory}
        breakDays={homeBreakDays}
        completionStore={completionStore}
        hideMetWeeklyQuotas
        plannedHabitIds={homeRange.plannedHabitIdsByDate?.[activeDate] ?? []}
        carriedRows={carriedRows}
      />
      {breakControls.controls}
    </Card>
  );

  // Day tasks this view already lists (the day's own and those carried over): their list tasks stay out of the tasks card.
  const shownDayTaskIds = useMemo(() => [...homeDayTasks, ...carryoverTasks].map((task) => task.id), [homeDayTasks, carryoverTasks]);
  const tasksCard = <HomeTasksCard tasks={listTasks} loadError={listTasksError} dayTaskIds={shownDayTaskIds} todayKey={todayKey} timeZone={timeZone} breakDays={homeBreakDays} />;

  const calendarCard = (
    <Card padding="lg" className="overflow-hidden">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[var(--muted-foreground)]">Monthly Rhythm</p>
          <h2 className="mt-1 text-2xl font-semibold text-[var(--card-foreground)]">Your month at a glance</h2>
        </div>
      </div>
      <HabitCalendar
        initialRangeData={initialCalendarRange}
        todayKey={todayKey}
        session={calendarSession}
        completionUpdates={completions}
        refreshKey={calendarRefreshKey}
        onDateSelect={(nextDate, nextRange) => {
          setActiveDate(nextDate);
          setHomeRange(nextRange);
          completionStore.mergeServerRows(nextRange.completions);
          setHomeDayTasks(nextRange.signalsByDate[nextDate]?.assignedTasks ?? []);
          setCarryoverTasks(nextRange.signalsByDate[nextDate]?.carryoverTasks ?? []);
        }}
      />
    </Card>
  );

  const oneDayCard = (
    <Card padding="lg" className="relative overflow-hidden">
      {oneDayDone && !oneDayExpanded ? (
        <div className="flex items-center justify-between gap-3">
          <button type="button" aria-expanded={false} onClick={() => setOneDayExpanded(true)} className="interaction-target inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
            <span className="text-[var(--success)]" aria-hidden="true">✓</span>
            All {homeDayTasks.length} done · Show
          </button>
        </div>
      ) : (
        <DayTaskList key={activeDate} initialTasks={homeDayTasks} date={activeDate} todayKey={todayKey} onTasksChange={(tasks) => { setHomeDayTasks(tasks); setCalendarRefreshKey((value) => value + 1); }} />
      )}
    </Card>
  );

  const carryoverCard = carryoverTasks.length > 0 ? (
    <Card padding="lg"><DayTaskList key={`carryover:${activeDate}`} initialTasks={carryoverTasks} date={activeDate} todayKey={todayKey} heading="From earlier days" showAdd={false} showAssignment lateAsOf={activeDate} breakDays={homeBreakDays} onTasksChange={(tasks) => { setCarryoverTasks(tasks); setCalendarRefreshKey((value) => value + 1); }} /></Card>
  ) : null;

  // A selected day with no tasks of its own leads with earlier days and the calendar; its empty Day tasks card follows.
  // Keyed siblings are reordered in place, so the calendar (and the day's task list) keep their state when the order flips.
  const dayColumn = (homeDayTasks.length === 0
    ? [['carryover', carryoverCard], ['calendar', calendarCard], ['one-day', oneDayCard]] as const
    : [['one-day', oneDayCard], ['carryover', carryoverCard], ['calendar', calendarCard]] as const
  ).map(([key, card]) => card && <Fragment key={key}>{card}</Fragment>);

  const slimEmptyRight = !reminderCards && dueCount === 0 ? (
    <Card padding="lg"><p className="text-sm text-[var(--muted-foreground)]">Nothing coming up. Enjoy the quiet, or add a task below.</p></Card>
  ) : null;

  return (
    <div className="@container/home mx-auto w-full max-w-6xl [overflow-wrap:anywhere] px-1 py-3 sm:px-2 sm:py-6">
      {breakControls.dialog}
      <section className="rounded-3xl bg-[var(--hero)] px-6 py-6 text-[var(--hero-foreground)] sm:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="mb-2 text-sm font-medium text-[var(--hero-muted)]">{selectedDateLabel}</p>
            <p
              id="home-hero-title"
              className={`font-display max-w-2xl text-2xl font-medium leading-snug sm:text-[1.75rem] ${heroQuote ? 'italic' : ''} ${heroClamp ? 'line-clamp-2 sm:line-clamp-3' : ''}`}
            >
              {heroQuote ? `“${heroText}”` : heroText}
            </p>
            {heroQuote && heroCanClamp && (
              <button type="button" aria-expanded={quoteExpanded} aria-controls="home-hero-title" onClick={() => setQuoteExpanded((value) => !value)} className="interaction-target mt-2 min-h-11 rounded-lg text-sm font-semibold text-[var(--hero-foreground)] underline decoration-[var(--hero-muted)] underline-offset-4">
                {quoteExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
            {heroCaption && <p className="mt-2 text-xs font-medium text-[var(--hero-muted)]">— {heroCaption}</p>}
            <p className="mt-3 text-sm text-[var(--hero-muted)]">{completionLabel}</p>
          </div>
          <Link href={`/journal/${activeDate}/edit`} className="interaction-target inline-flex min-h-11 w-fit shrink-0 items-center max-w-full gap-2 rounded-xl bg-[var(--hero-action)] px-4 py-2.5 text-sm font-semibold text-[var(--hero-action-foreground)]">
            <PencilIcon className="h-4 w-4" />
            {selectedHasJournal ? 'Continue writing' : isToday ? 'Write today' : 'Write for this day'}
          </Link>
        </div>
      </section>

      {currentBreak && <div className="mt-6"><HomeBreakCard activeBreak={currentBreak} todayKey={todayKey} onEnded={handleBreakEnded} /></div>}

      {/* Below xl: stacked hero → reminders → habits → day column → tasks. */}
      <div data-home-layout="stacked" className="mt-6 space-y-6 xl:@min-[52rem]/home:hidden">
        {reminderCards}
        {habitsCard}
        {dayColumn}
        {tasksCard}
      </div>

      {/* xl: two columns — left (wider) reminders/habits/tasks, right the day column. */}
      <div data-home-layout="wide" className="mt-6 hidden gap-6 xl:@min-[52rem]/home:grid xl:grid-cols-[minmax(0,1.6fr)_minmax(22rem,1fr)]">
        <div className="space-y-6">
          {reminderCards}
          {habitsCard}
          {tasksCard}
        </div>
        <div className="space-y-6">
          {dayColumn}
          {slimEmptyRight}
        </div>
      </div>
    </div>
  );
}

/**
 * HomeBreakCard: a calm note while today is inside a break. "End break" confirms, then ends the break as of
 * yesterday (a break that started today is removed), and the card steps aside.
 */
function HomeBreakCard({ activeBreak, todayKey, onEnded }: { activeBreak: ActiveBreak; todayKey: string; onEnded: (ended: ActiveBreak) => void }) {
  const headingId = useId();
  const { addToast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const sameYear = activeBreak.end_date.slice(0, 4) === todayKey.slice(0, 4);
  const until = activeBreak.end_date === todayKey
    ? 'On break today'
    : `On break until ${formatCalendarDateKey(activeBreak.end_date, sameYear ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
  const startsToday = activeBreak.start_date >= todayKey;
  const endBreak = () => startTransition(async () => {
    const result = await endBreakToday(activeBreak.id);
    if (result.error) {
      addToast(result.error.message, 'error');
      setConfirming(false);
      return;
    }
    setConfirming(false);
    addToast('Break ended. Welcome back.', 'success');
    onEnded(activeBreak);
  });

  return (
    <Card padding="lg" className="border-dashed">
      <section aria-labelledby={headingId} className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id={headingId} className="text-lg font-semibold text-[var(--card-foreground)]">{until}</h2>
          {activeBreak.label && <p className="mt-0.5 break-words text-sm font-medium text-[var(--card-foreground)]">{activeBreak.label}</p>}
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">On break. Nothing is due, but anything you do still counts.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setConfirming(true)}>End break</Button>
          <Link href="/settings/breaks" className={buttonClass('ghost', 'md')}>Manage breaks</Link>
        </div>
      </section>
      <ConfirmModal open={confirming} title="End this break?" confirmLabel="End break" pending={pending} onConfirm={endBreak} onClose={() => setConfirming(false)}>
        {startsToday ? 'This break starts today, so it will be removed. Today’s habits are due again.' : 'The break will end yesterday. Today’s habits are due again.'}
      </ConfirmModal>
    </Card>
  );
}

function RemindersCard({ reminders, asOfDate, todayKey, timeZone, breakDays }: { reminders: Note[]; asOfDate: string; todayKey: string; timeZone: string; breakDays: ReadonlySet<string> }) {
  return <Card padding="lg"><p className="text-sm font-medium text-[var(--warning)]">Reminders</p><h2 className="mt-1 text-xl font-semibold">Keep in mind</h2><div className="mt-4 space-y-3">{reminders.slice(0, HOME_REMINDER_LIMIT).map((reminder) => <Link key={reminder.id} href="/notes" className="block rounded-xl bg-[var(--secondary)] p-3"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="min-w-0 font-medium">{reminder.title}</p>{reminder.reminder_at && <LateBadge days={breakAwareDaysLate(dateKeyFromTimestamp(reminder.reminder_at, timeZone), asOfDate, breakDays)} className="shrink-0" />}</div><p className="mt-1 text-xs text-[var(--muted-foreground)]">{reminder.reminder_at && reminderWhenLabel(reminder.reminder_at, timeZone, todayKey)}</p></Link>)}</div></Card>;
}
