'use client';

import { useEffect, useMemo, useState } from 'react';
import Calendar from 'react-calendar';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { loadCalendarRange } from '@/actions/calendar';
import { calculateDailyProgress } from '@/lib/daily-progress';
import {
  dateKeyFromCalendarTile,
  formatCalendarDateKey,
} from '@/lib/calendar-date';
import { getCalendarDays, getCalendarVisibleRange, parseCalendarUrlState, stepCalendarDate, type CalendarView } from '@/lib/calendar-view';
import type { CalendarDaySignals, CalendarRangeData } from '@/lib/calendar-range';
import type { HabitCompletion } from '@/types/database';
import './calendar.css';

type CalendarValue = Date | [Date | null, Date | null] | null;
export { getCalendarDays, getCalendarVisibleRange, parseCalendarUrlState, stepCalendarDate, type CalendarView } from '@/lib/calendar-view';
export type CalendarDayStatus = 'future' | 'rest' | 'complete' | 'progress' | 'low';

export function getCalendarDayStatus(percentage: number | null, isFuture: boolean, isToday = false, failureThreshold = 65): CalendarDayStatus {
  if (isFuture) return 'future';
  if (percentage === null) return 'rest';
  if (percentage === 100) return 'complete';
  if (isToday) return 'progress';
  return percentage < failureThreshold ? 'low' : 'progress';
}

export function getCalendarStatusLabel(status: CalendarDayStatus, failureThreshold: number): string {
  if (status === 'complete') return 'Complete';
  if (status === 'future') return 'Upcoming';
  if (status === 'rest') return 'No applicable items';
  if (status === 'low') return `Below ${failureThreshold}% threshold`;
  return 'In progress';
}

interface HabitCalendarProps {
  initialRangeData: CalendarRangeData;
  todayKey: string;
  completionUpdates: HabitCompletion[];
  refreshKey?: number;
}

export function HabitCalendar({ initialRangeData, todayKey, completionUpdates, refreshKey = 0 }: HabitCalendarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { view, dateKey: selectedDate } = parseCalendarUrlState(searchParams.get('view'), searchParams.get('date'), todayKey);
  const [rangeData, setRangeData] = useState(initialRangeData);
  const [loadedRefreshKey, setLoadedRefreshKey] = useState(0);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [failedRange, setFailedRange] = useState<string | null>(null);
  const days = useMemo(() => getCalendarDays(selectedDate, view), [selectedDate, view]);
  const visibleRange = useMemo(() => getCalendarVisibleRange(selectedDate, view), [selectedDate, view]);
  const isCurrentRange = rangeData.startDateKey === visibleRange.startDateKey && rangeData.endDateKey === visibleRange.endDateKey;
  const visibleRangeKey = `${visibleRange.startDateKey}:${visibleRange.endDateKey}`;
  const hasLoadError = failedRange === visibleRangeKey;

  useEffect(() => {
    if (isCurrentRange && loadedRefreshKey === refreshKey) return;
    let cancelled = false;
    void loadCalendarRange(visibleRange.startDateKey, visibleRange.endDateKey).then((nextRange) => {
      if (!cancelled) {
        setRangeData(nextRange);
        setLoadedRefreshKey(refreshKey);
      }
    }).catch(() => {
      if (!cancelled) setFailedRange(visibleRangeKey);
    });
    return () => { cancelled = true; };
  }, [isCurrentRange, loadedRefreshKey, refreshKey, reloadAttempt, visibleRange, visibleRangeKey]);

  const completions = useMemo(() => {
    const updates = completionUpdates.filter((completion) => completion.completed_date >= rangeData.startDateKey && completion.completed_date <= rangeData.endDateKey);
    if (updates.length === 0) return rangeData.completions;
    const updateKeys = new Set(updates.map((completion) => `${completion.habit_id}:${completion.completed_date}`));
    return [...rangeData.completions.filter((completion) => !updateKeys.has(`${completion.habit_id}:${completion.completed_date}`)), ...updates];
  }, [completionUpdates, rangeData.completions, rangeData.endDateKey, rangeData.startDateKey]);

  const changeState = (dateKey: string, nextView = view) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('date', dateKey);
    params.set('view', nextView);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const progressFor = (dateKey: string) => calculateDailyProgress({
    dateKey,
    timeZone: rangeData.timeZone,
    habits: rangeData.habits,
    completions,
    dayTasks: rangeData.signalsByDate[dateKey]?.assignedTasks ?? [],
  });
  const statusFor = (dateKey: string) => getCalendarDayStatus(
    progressFor(dateKey).completionPercentage,
    dateKey > todayKey,
    dateKey === todayKey,
    rangeData.failureThreshold,
  );
  const signalsFor = (dateKey: string): CalendarDaySignals => rangeData.signalsByDate[dateKey] ?? { assignedTasks: [], carryoverCount: 0, hasJournal: false, hasReminder: false };
  const indicatorLabelsFor = (dateKey: string) => {
    const signals = signalsFor(dateKey);
    return [
      signals.assignedTasks.length > 0 ? `${signals.assignedTasks.length} assigned task${signals.assignedTasks.length === 1 ? '' : 's'}` : null,
      signals.carryoverCount > 0 ? `${signals.carryoverCount} carryover task${signals.carryoverCount === 1 ? '' : 's'}` : null,
      signals.hasJournal ? 'Journal entry' : null,
      signals.hasReminder ? 'Reminder' : null,
    ].filter(Boolean) as string[];
  };
  const title = view === 'month'
    ? formatCalendarDateKey(selectedDate, { month: 'long', year: 'numeric' })
    : view === 'week'
      ? `${formatCalendarDateKey(days[0], { day: 'numeric', month: 'short' })} – ${formatCalendarDateKey(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
      : formatCalendarDateKey(selectedDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className="habit-calendar" data-testid="habit-calendar" aria-label="Calendar">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[var(--secondary)] p-1" role="group" aria-label="Calendar view">
          {(['month', 'week', 'day'] as CalendarView[]).map((item) => (
            <button key={item} type="button" aria-pressed={view === item} onClick={() => changeState(selectedDate, item)} className={`min-h-11 rounded-lg px-3 text-sm font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${view === item ? 'bg-[var(--card)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>
              {item.slice(0, 1).toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={`Previous ${view}`} onClick={() => changeState(stepCalendarDate(selectedDate, view, -1))} className="h-11 w-11 rounded-xl text-xl transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">‹</button>
          <button type="button" onClick={() => changeState(todayKey)} className="min-h-11 rounded-xl px-3 text-sm font-semibold transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Today</button>
          <button type="button" aria-label={`Next ${view}`} onClick={() => changeState(stepCalendarDate(selectedDate, view, 1))} className="h-11 w-11 rounded-xl text-xl transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">›</button>
        </div>
      </div>
      <p className="mb-4 text-sm font-semibold text-[var(--card-foreground)]" aria-live="polite">{title}</p>

      {!isCurrentRange ? (
        <div className="flex min-h-64 items-center justify-center rounded-2xl bg-[var(--secondary)] p-4 text-sm text-[var(--muted-foreground)]" role="status" aria-live="polite">
          {hasLoadError ? <div className="flex flex-col items-center gap-3"><span>Calendar data could not be updated.</span><button type="button" onClick={() => setReloadAttempt((attempt) => attempt + 1)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 font-semibold text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Try again</button></div> : 'Loading calendar…'}
        </div>
      ) : view === 'month' ? (
        <Calendar
          onChange={(value: CalendarValue) => { if (value instanceof Date) changeState(dateKeyFromCalendarTile(value), 'day'); }}
          value={null}
          activeStartDate={new Date(`${selectedDate}T12:00:00`)}
          onActiveStartDateChange={({ activeStartDate }: { activeStartDate: Date | null }) => { if (activeStartDate) changeState(dateKeyFromCalendarTile(activeStartDate), 'month'); }}
          tileClassName={({ date, view: tileView }: { date: Date; view: string }) => tileView === 'month' ? `habit-calendar__day habit-calendar__day--${statusFor(dateKeyFromCalendarTile(date))}` : ''}
          tileContent={({ date, view: tileView }: { date: Date; view: string }) => {
            if (tileView !== 'month') return null;
            const dateKey = dateKeyFromCalendarTile(date);
            const progress = progressFor(dateKey);
            const indicators = indicatorLabelsFor(dateKey);
            const status = getCalendarStatusLabel(statusFor(dateKey), rangeData.failureThreshold);
            return <span className="habit-calendar__indicators" title={`${status}${progress.completionPercentage === null ? '' : `, ${progress.completed} of ${progress.scheduled} complete`}${indicators.length ? `, ${indicators.join(', ')}` : ''}`}><span aria-hidden="true">{indicators.map((label) => label[0]).join(' ')}</span><span className="sr-only">{status}. {progress.completionPercentage === null ? 'No applicable items.' : `${progress.completed} of ${progress.scheduled} complete.`}{indicators.length ? ` ${indicators.join(', ')}.` : ''}</span></span>;
          }}
          locale="en-US" minDetail="month" maxDetail="month" showNavigation={false} showNeighboringMonth calendarType="iso8601" className="w-full border-0"
        />
      ) : (
        <div className={view === 'week' ? 'grid gap-3 md:grid-cols-7' : 'space-y-3'}>
          {days.map((dateKey) => {
            const progress = progressFor(dateKey);
            const status = statusFor(dateKey);
            const indicators = indicatorLabelsFor(dateKey);
            const signals = signalsFor(dateKey);
            return <Link key={dateKey} href={`/day/${dateKey}`} className={`habit-calendar__summary habit-calendar__summary--${status} block rounded-2xl border p-4 transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]`}>
              <p className="text-sm font-semibold">{formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
              <p className="mt-2 text-sm">{progress.completed} / {progress.scheduled} · {progress.completionPercentage === null ? 'No items' : `${progress.completionRate}%`}</p>
              <span className="mt-2 block text-xs font-medium">{getCalendarStatusLabel(status, rangeData.failureThreshold)}{indicators.length ? ` · ${indicators.join(', ')}` : ''}</span>
              {view === 'day' && <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-current/15 pt-3 text-xs"><div><dt className="sr-only">Applicable habits</dt><dd>{progress.habitsCompleted}/{progress.habitsScheduled} habits</dd></div><div><dt className="sr-only">Assigned tasks</dt><dd>{signals.assignedTasks.length} assigned task{signals.assignedTasks.length === 1 ? '' : 's'}</dd></div><div><dt className="sr-only">Carryover tasks</dt><dd>{signals.carryoverCount} carryover</dd></div><div><dt className="sr-only">Other day items</dt><dd>{signals.hasReminder ? 'Reminder' : 'No reminder'} · {signals.hasJournal ? 'Journal entry' : 'No journal'}</dd></div></dl>}
            </Link>;
          })}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--muted-foreground)]"><LegendItem color="bg-[#73a98d]" label="Complete" /><LegendItem color="bg-[#e7bf76]" label="In progress" /><LegendItem color="bg-[#c96862]" label={`Under ${rangeData.failureThreshold}%`} /><LegendItem color="bg-[#d9d4c8]" label="Upcoming or no applicable items" /></div>
    </section>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return <div className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${color}`} aria-hidden="true" /><span>{label}</span></div>;
}
