'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { HabitCalendar } from '@/components/calendar';
import { TodayHabitList } from '@/components/habits';
import { Card } from '@/components/ui';
import { DayTaskList } from '@/components/day-tasks';
import { getHabitsDueOnDate } from '@/lib/habits/scheduling';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { Category, DayTask, Habit, HabitCompletion, Note, Quote, Task } from '@/types/database';
import type { PlannerReminderCue } from '@/types/planner';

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
  backlogTasks?: Task[];
}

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
  quote,
  plannerCues = [],
  backlogTasks = [],
}: HomeDashboardProps) {
  const [completions, setCompletions] = useState(initialCompletions);
  const [homeDayTasks, setHomeDayTasks] = useState(dayTasks);
  const [activeDate, setActiveDate] = useState(dateKey);
  const [homeRange, setHomeRange] = useState(initialCalendarRange);
  const [carryoverTasks, setCarryoverTasks] = useState(initialCalendarRange.signalsByDate[dateKey]?.carryoverTasks ?? []);
  const [calendarRefreshKey, setCalendarRefreshKey] = useState(0);
  const today = useMemo(() => new Date(), []);
  const isToday = activeDate === todayKey;
  const selectedDateLabel = formatCalendarDateKey(activeDate, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const selectedHasJournal = homeRange.signalsByDate[activeDate]?.hasJournal ?? (activeDate === dateKey && hasJournalEntry);
  const dueToday = useMemo(
    () => getHabitsDueOnDate(homeRange.habits, activeDate, timeZone),
    [homeRange.habits, activeDate, timeZone]
  );
  const completedToday = useMemo(() => {
    const completionByHabit = new Map(
      completions
        .filter((completion) => completion.completed_date === activeDate)
        .map((completion) => [completion.habit_id, completion])
    );
    return dueToday.filter((habit) => isHabitCompletionComplete(habit, completionByHabit.get(habit.id))).length;
  }, [dueToday, completions, activeDate]);

  const completionLabel =
    dueToday.length === 0
      ? 'A slow day, by design'
      : `${completedToday} of ${dueToday.length} habits complete`;
  const welcomeMessage = [
    'Make a little room for yourself today.',
    'Small steps still make a day feel like yours.',
    'A gentle rhythm is enough for today.',
    'Leave a little space for what matters.',
  ][today.getDate() % 4];

  // The hero title is the day's quote when there is one; otherwise the welcome line. A quote also
  // shows a caption (author/source) and, when long, a Show more toggle that releases the clamp.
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
      {plannerCues.length > 0 && <PlannerCuesCard cues={plannerCues} activeDate={activeDate} />}
      {reminders.length > 0 && <RemindersCard reminders={reminders} />}
    </>
  ) : null;

  const habitsCard = (
    <Card padding="lg">
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <h2 className="text-lg font-semibold text-[var(--card-foreground)]">Today’s habits</h2>
        <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success)] tabular-nums">
          {dueToday.length === 0 ? 'Open day' : `${completedToday}/${dueToday.length}`}
        </span>
      </div>
      <TodayHabitList
        key={activeDate}
        habits={homeRange.habits as HabitWithCategory[]}
        completions={completions}
        dateKey={activeDate}
        todayKey={todayKey}
        timeZone={timeZone}
        userId={userId}
        onUpdate={(completion) => {
          if (!completion) return;
          setCompletions((items) => [...items.filter((item) => item.id !== completion.id && !(item.habit_id === completion.habit_id && item.completed_date === completion.completed_date)), completion]);
        }}
      />
    </Card>
  );

  const backlogCard = (
    <Card padding="lg"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium text-[var(--muted-foreground)]">Backlog</p><h2 className="mt-1 text-xl font-semibold">Next loose tasks</h2></div><Link href="/tasks" className="interaction-target inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary)]">Open tasks <span aria-hidden="true">→</span></Link></div>{backlogTasks.length > 0 ? <ol className="mt-4 space-y-2">{backlogTasks.map((task, index) => <li key={task.id} className="flex min-w-0 items-center gap-3 rounded-xl bg-[var(--secondary)] px-3 py-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--background)] text-xs font-semibold text-[var(--muted-foreground)]">{index + 1}</span><span className="min-w-0 flex-1 truncate text-sm font-medium">{task.name}</span>{task.effort && <span className="shrink-0 text-xs text-[var(--muted-foreground)] tabular-nums">{task.effort}/5</span>}</li>)}</ol> : <p className="mt-4 text-sm text-[var(--muted-foreground)]">No undated tasks yet.</p>}<Link href="/tasks/history" className="mt-3 inline-flex min-h-11 items-center text-sm text-[var(--muted-foreground)]">Task history →</Link></Card>
  );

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
        completionUpdates={completions}
        refreshKey={calendarRefreshKey}
        onDateSelect={(nextDate, nextRange) => {
          setActiveDate(nextDate);
          setHomeRange(nextRange);
          setCompletions((items) => {
            const incomingKeys = new Set(nextRange.completions.map((item) => `${item.habit_id}:${item.completed_date}`));
            return [...items.filter((item) => !incomingKeys.has(`${item.habit_id}:${item.completed_date}`)), ...nextRange.completions];
          });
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
    <Card padding="lg"><DayTaskList key={`carryover:${activeDate}`} initialTasks={carryoverTasks} date={activeDate} todayKey={todayKey} heading="From earlier days" eyebrow="Carryover" showAdd={false} showAssignment onTasksChange={(tasks) => { setCarryoverTasks(tasks); setCalendarRefreshKey((value) => value + 1); }} /></Card>
  ) : null;

  const slimEmptyRight = !reminderCards && dueToday.length === 0 ? (
    <Card padding="lg"><p className="text-sm text-[var(--muted-foreground)]">Nothing coming up. Enjoy the quiet, or add a task below.</p></Card>
  ) : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-1 py-3 sm:px-2 sm:py-6">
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
          <Link href={`/journal/${activeDate}/edit`} className="interaction-target inline-flex min-h-11 w-fit shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--hero-action)] px-4 py-2.5 text-sm font-semibold text-[var(--hero-action-foreground)]">
            <PencilIcon className="h-4 w-4" />
            {selectedHasJournal ? 'Continue writing' : isToday ? 'Write today' : 'Write for this day'}
          </Link>
        </div>
      </section>

      {/* Below xl: stacked hero → reminders → habits → one-day → carryover → calendar → backlog. */}
      <div className="mt-6 space-y-6 xl:hidden">
        {reminderCards}
        {habitsCard}
        {oneDayCard}
        {carryoverCard}
        {calendarCard}
        {backlogCard}
      </div>

      {/* xl: two columns — left (wider) reminders/habits/backlog, right one-day/carryover/calendar. */}
      <div className="mt-6 hidden gap-6 xl:grid xl:grid-cols-[minmax(0,1.6fr)_minmax(22rem,1fr)]">
        <div className="space-y-6">
          {reminderCards}
          {habitsCard}
          {backlogCard}
        </div>
        <div className="space-y-6">
          {oneDayCard}
          {carryoverCard}
          {calendarCard}
          {slimEmptyRight}
        </div>
      </div>
    </div>
  );
}

function RemindersCard({ reminders }: { reminders: Note[] }) {
  return <Card padding="lg"><p className="text-sm font-medium text-[var(--warning)]">Reminders</p><h2 className="mt-1 text-xl font-semibold">Keep in mind</h2><div className="mt-4 space-y-3">{reminders.slice(0, 5).map((reminder) => <Link key={reminder.id} href="/notes" className="block rounded-xl bg-[var(--secondary)] p-3"><p className="font-medium">{reminder.title}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">{reminder.reminder_at && format(new Date(reminder.reminder_at), 'd MMMM yyyy, HH:mm')}</p></Link>)}</div></Card>;
}

function PlannerCuesCard({ cues, activeDate }: { cues: PlannerReminderCue[]; activeDate: string }) {
  return <section aria-labelledby="planner-reminders-heading" className="rounded-2xl border border-[var(--warning-soft)] bg-[var(--warning-soft)] p-4 text-[var(--card-foreground)]"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--warning)]">Reminder window</p><h2 id="planner-reminders-heading" className="mt-1 text-sm font-semibold">Coming up in your planner</h2></div><Link href={`/planner?date=${activeDate}&orientation=vertical`} className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary)]">Open planner <span aria-hidden="true">→</span></Link></div><div className="mt-3 flex gap-2 overflow-x-auto pb-1">{cues.map((cue) => <Link key={cue.occurrenceKey} href={cue.href} className="flex min-w-[13rem] items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-[var(--card-foreground)]"><BellCueIcon /><span><span className="block text-sm font-semibold">{cue.title}</span><span className="mt-1 block text-xs text-[var(--muted-foreground)]">{cue.startsAtLabel} · {cue.kind}</span></span></Link>)}</div></section>;
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="m16.862 4.487 1.65-1.65a2.12 2.12 0 0 1 3 3l-1.65 1.65M16.862 4.487 8.25 13.1m8.612-8.613 3 3M8.25 13.1l-4.1 1.1 1.1-4.1m3 3 8.612 8.613"
      />
    </svg>
  );
}

function BellCueIcon() {
  return <svg className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" /></svg>;
}
