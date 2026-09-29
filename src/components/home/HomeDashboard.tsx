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

  // The hero title is the day's quote when there is one, sized by its length; otherwise the
  // welcome line. A quote also shows a caption (author/source) and, when long, a Show more toggle.
  const heroQuote = quote?.excerpt ? quote : null;
  const [quoteExpanded, setQuoteExpanded] = useState(false);
  const heroText = heroQuote ? heroQuote.excerpt : isToday ? welcomeMessage : 'A clear view of this day.';
  const heroLength = heroText.length;
  const heroSize = heroLength <= 90 ? 'text-3xl sm:text-[2rem]' : heroLength <= 180 ? 'text-2xl' : 'text-xl';
  const heroClamp = heroQuote && heroLength > 180 && !quoteExpanded;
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
    <Card padding="lg" className="relative overflow-hidden">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[#6c8777]">{isToday ? 'Today' : selectedDateLabel}</p>
          <h2 className="mt-1 text-xl font-semibold text-[var(--card-foreground)]">Keep your promises small</h2>
        </div>
        <span className="rounded-full bg-[#e5f0e8] px-3 py-1 text-xs font-semibold text-[#477760] dark:bg-[#335544] dark:text-[#c7e4d1]">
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
    <Card padding="lg"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium text-[#6c8777]">Backlog</p><h2 className="mt-1 text-xl font-semibold">Next loose tasks</h2></div><Link href="/tasks" className="interaction-target inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary)]">Open tasks <span aria-hidden="true">→</span></Link></div>{backlogTasks.length > 0 ? <ol className="mt-4 space-y-2">{backlogTasks.map((task, index) => <li key={task.id} className="flex min-w-0 items-center gap-3 rounded-xl bg-[var(--secondary)] px-3 py-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--background)] text-xs font-semibold text-[var(--muted-foreground)]">{index + 1}</span><span className="min-w-0 flex-1 truncate text-sm font-medium">{task.name}</span>{task.effort && <span className="shrink-0 text-xs text-[var(--muted-foreground)] tabular-nums">{task.effort}/5</span>}</li>)}</ol> : <p className="mt-4 text-sm text-[var(--muted-foreground)]">No undated tasks yet.</p>}<Link href="/tasks/history" className="mt-3 inline-flex min-h-11 items-center text-sm text-[var(--muted-foreground)]">Task history →</Link></Card>
  );

  const calendarCard = (
    <Card padding="lg" className="overflow-hidden">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[#6c8777]">Monthly Rhythm</p>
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
            <span className="text-[#4f8a65] dark:text-[#9bc7a9]" aria-hidden="true">✓</span>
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
      <section className="relative overflow-hidden rounded-3xl bg-[#355e51] px-6 py-7 text-white shadow-[0_18px_45px_rgb(43_80_67_/_0.22)] sm:px-8">
        <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#9bc7b4]/25 blur-2xl" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-[#e7bf76]/15 blur-2xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="mb-2 text-sm font-medium tracking-[0.16em] text-[#d4e7dc] uppercase">{selectedDateLabel}</p>
            <h2 id="home-hero-title" className={`max-w-2xl font-semibold [text-wrap:balance] ${heroSize} ${heroClamp ? 'line-clamp-4' : ''}`}>
              {heroQuote ? `“${heroText}”` : heroText}
            </h2>
            {heroQuote && heroLength > 180 && (
              <button type="button" aria-expanded={quoteExpanded} aria-controls="home-hero-title" onClick={() => setQuoteExpanded((value) => !value)} className="interaction-target mt-2 min-h-11 rounded-lg text-sm font-semibold text-white underline decoration-white/50 underline-offset-4">
                {quoteExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
            {heroCaption && <p className="mt-2 text-xs font-medium text-[#cfe2d7]">— {heroCaption}</p>}
            <p className="mt-3 text-sm text-[#d8e8df]">{completionLabel}</p>
          </div>
          <Link href={`/journal/${activeDate}/edit`} className="interaction-target inline-flex min-h-11 w-fit shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[#fffaf1] px-4 py-2.5 text-sm font-semibold text-[#315648] shadow-sm hover:bg-white">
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

      {/* xl: two columns — left calendar/one-day/carryover, right reminders/habits/backlog. */}
      <div className="mt-6 hidden gap-6 xl:grid xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]">
        <div className="space-y-6">
          {calendarCard}
          {oneDayCard}
          {carryoverCard}
        </div>
        <div className="space-y-6">
          {reminderCards}
          {habitsCard}
          {backlogCard}
          {slimEmptyRight}
        </div>
      </div>
    </div>
  );
}

function RemindersCard({ reminders }: { reminders: Note[] }) {
  return <Card padding="lg"><p className="text-sm font-medium text-[#806d49] dark:text-[#d9c48b]">Reminders</p><h2 className="mt-1 text-xl font-semibold">Keep in mind</h2><div className="mt-4 space-y-3">{reminders.slice(0, 5).map((reminder) => <Link key={reminder.id} href="/notes" className="block rounded-xl bg-[var(--secondary)] p-3"><p className="font-medium">{reminder.title}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">{reminder.reminder_at && format(new Date(reminder.reminder_at), 'd MMMM yyyy, HH:mm')}</p></Link>)}</div></Card>;
}

function PlannerCuesCard({ cues, activeDate }: { cues: PlannerReminderCue[]; activeDate: string }) {
  return <section aria-labelledby="planner-reminders-heading" className="rounded-2xl border border-[#d9c9a6] bg-[#fbf6ed] p-4 text-[#3f493f] shadow-[0_8px_22px_rgb(80_65_38_/_0.06)] dark:border-[#594d33] dark:bg-[#332f23] dark:text-[#edf2ec]"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#806d49] dark:text-[#d9c48b]">Reminder window</p><h2 id="planner-reminders-heading" className="mt-1 text-sm font-semibold">Coming up in your planner</h2></div><Link href={`/planner?date=${activeDate}&orientation=vertical`} className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary)]">Open planner <span aria-hidden="true">→</span></Link></div><div className="mt-3 flex gap-2 overflow-x-auto pb-1">{cues.map((cue) => <Link key={cue.occurrenceKey} href={cue.href} className="flex min-w-[13rem] items-start gap-2 rounded-xl border border-[#e4d8bf] bg-[#fffdf9] p-3 text-[#29342d] dark:border-[#514832] dark:bg-[#29291f] dark:text-[#edf2ec]"><BellCueIcon /><span><span className="block text-sm font-semibold">{cue.title}</span><span className="mt-1 block text-xs text-[var(--muted-foreground)]">{cue.startsAtLabel} · {cue.kind}</span></span></Link>)}</div></section>;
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
  return <svg className="mt-0.5 h-4 w-4 shrink-0 text-[#806d49] dark:text-[#d9c48b]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" /></svg>;
}
