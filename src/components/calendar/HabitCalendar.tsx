'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { loadCalendarRange } from '@/actions/calendar';
import { calculateDailyProgressFromIndex, createDailyProgressIndex, withDailyProgressDayTasks, type DailyProgress } from '@/lib/daily-progress';
import { addCalendarDays, formatCalendarDateKey } from '@/lib/calendar-date';
import { getCalendarStatusLabel, getCalendarTone, type CalendarDayStatus } from '@/lib/calendar-tone';
import { getCalendarDays, getCalendarVisibleRange, parseCalendarUrlState, stepCalendarDate, type CalendarView } from '@/lib/calendar-view';
import { getWeeklyQuotaProgress } from '@/lib/habits/scheduling';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { CalendarDaySignals, CalendarRangeData } from '@/lib/calendar-range';
import type { HabitCompletion } from '@/types/database';
import './calendar.css';

export { getCalendarDays, getCalendarVisibleRange, parseCalendarUrlState, stepCalendarDate, type CalendarView } from '@/lib/calendar-view';
export type { CalendarDayStatus } from '@/lib/calendar-tone';

export function getCalendarDayStatus(percentage: number | null, isFuture: boolean, isToday = false, failureThreshold = 65, isBreak = false): CalendarDayStatus {
  return getCalendarTone(percentage, { isFuture, isToday, isBreak, failureThreshold }).status;
}
export { getCalendarStatusLabel } from '@/lib/calendar-tone';

interface HabitCalendarProps {
  initialRangeData: CalendarRangeData;
  todayKey: string;
  completionUpdates: HabitCompletion[];
  refreshKey?: number;
  onDateSelect?: (dateKey: string, range: CalendarRangeData) => void;
}

const EMPTY_SIGNALS: CalendarDaySignals = { assignedTasks: [], carryoverTasks: [], carryoverCount: 0, hasJournal: false, hasReminder: false };

interface CalendarDayView {
  progress: DailyProgress;
  tone: ReturnType<typeof getCalendarTone>;
  style: CSSProperties;
  indicators: string[];
}

function indicatorLabels(signals: CalendarDaySignals): string[] {
  return [
    signals.assignedTasks.length ? `${signals.assignedTasks.length} assigned task${signals.assignedTasks.length === 1 ? '' : 's'}` : null,
    signals.carryoverCount ? `${signals.carryoverCount} carryover task${signals.carryoverCount === 1 ? '' : 's'}` : null,
    signals.hasJournal ? 'Journal entry' : null,
    signals.hasReminder ? 'Reminder' : null,
  ].filter(Boolean) as string[];
}

function toneStyle(tone: number | null): CSSProperties {
  if (tone === null) return {};
  const green = Math.round(tone * 1000) / 10;
  return { background: `color-mix(in oklch, var(--calendar-progress-start) ${100 - green}%, var(--calendar-progress-end) ${green}%)` };
}

function containsRange(container: CalendarRangeData, start: string, end: string) {
  return container.startDateKey <= start && container.endDateKey >= end;
}

export function HabitCalendar({ initialRangeData, todayKey, completionUpdates, refreshKey = 0, onDateSelect }: HabitCalendarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialState = useMemo(() => parseCalendarUrlState(searchParams.get('view'), searchParams.get('date'), todayKey), [searchParams, todayKey]);
  const [view, setView] = useState<CalendarView>(initialState.view);
  const [selectedDate, setSelectedDate] = useState(initialState.dateKey);
  const [rangeData, setRangeData] = useState(initialRangeData);
  const [loadingRange, setLoadingRange] = useState<string | null>(null);
  const [failedRange, setFailedRange] = useState<string | null>(null);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const cache = useRef<CalendarRangeData[]>([initialRangeData]);
  const inFlight = useRef(new Map<string, Promise<CalendarRangeData>>());
  const loadedRefreshKey = useRef(0);
  const cacheRefreshKey = useRef(0);
  const selectedDateRef = useRef(selectedDate);
  const onDateSelectRef = useRef(onDateSelect);
  const days = useMemo(() => getCalendarDays(selectedDate, view), [selectedDate, view]);
  const visibleRange = useMemo(() => getCalendarVisibleRange(selectedDate, view), [selectedDate, view]);
  const visibleRangeKey = `${visibleRange.startDateKey}:${visibleRange.endDateKey}`;
  const hasVisibleData = containsRange(rangeData, visibleRange.startDateKey, visibleRange.endDateKey);

  useEffect(() => { selectedDateRef.current = selectedDate; }, [selectedDate]);
  useEffect(() => { onDateSelectRef.current = onDateSelect; }, [onDateSelect]);

  useEffect(() => {
    const syncFromHistory = () => {
      const params = new URLSearchParams(window.location.search);
      const next = parseCalendarUrlState(params.get('view'), params.get('date'), todayKey);
      setView(next.view);
      setSelectedDate(next.dateKey);
      const available = cache.current.find((item) => containsRange(item, next.dateKey, next.dateKey));
      if (available) onDateSelectRef.current?.(next.dateKey, available);
    };
    window.addEventListener('popstate', syncFromHistory);
    return () => window.removeEventListener('popstate', syncFromHistory);
  }, [todayKey]);

  useEffect(() => {
    if (cacheRefreshKey.current !== refreshKey) {
      cache.current = [];
      cacheRefreshKey.current = refreshKey;
    }
    const cached = cache.current.find((item) => containsRange(item, visibleRange.startDateKey, visibleRange.endDateKey));
    if (cached && loadedRefreshKey.current === refreshKey) {
      if (cached !== rangeData) setRangeData(cached);
      setLoadingRange(null);
      return;
    }
    const key = `${visibleRangeKey}:${refreshKey}`;
    let request = inFlight.current.get(key);
    if (!request) {
      request = loadCalendarRange(visibleRange.startDateKey, visibleRange.endDateKey);
      inFlight.current.set(key, request);
    }
    let cancelled = false;
    setLoadingRange(visibleRangeKey);
    setFailedRange(null);
    void request.then((next) => {
      if (cancelled) return;
      cache.current = [next, ...cache.current.filter((item) => !(item.startDateKey === next.startDateKey && item.endDateKey === next.endDateKey))];
      loadedRefreshKey.current = refreshKey;
      setRangeData(next);
      setLoadingRange(null);
      if (containsRange(next, selectedDateRef.current, selectedDateRef.current)) onDateSelectRef.current?.(selectedDateRef.current, next);
      inFlight.current.delete(key);
    }).catch(() => {
      if (!cancelled) {
        setFailedRange(visibleRangeKey);
        setLoadingRange(null);
      }
      inFlight.current.delete(key);
    });
    return () => { cancelled = true; };
    // rangeData is deliberately resolved through the range cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, reloadAttempt, visibleRange.endDateKey, visibleRange.startDateKey, visibleRangeKey]);

  const prefetchRange = (dateKey: string, nextView = view) => {
    const adjacent = getCalendarVisibleRange(dateKey, nextView);
    if (cache.current.some((item) => containsRange(item, adjacent.startDateKey, adjacent.endDateKey))) return;
    const key = `${adjacent.startDateKey}:${adjacent.endDateKey}:${refreshKey}`;
    if (inFlight.current.has(key)) return;
    const request = loadCalendarRange(adjacent.startDateKey, adjacent.endDateKey);
    inFlight.current.set(key, request);
    void request.then((next) => {
      cache.current = [next, ...cache.current.filter((item) => !(item.startDateKey === next.startDateKey && item.endDateKey === next.endDateKey))];
    }).catch(() => undefined).finally(() => inFlight.current.delete(key));
  };

  const completions = useMemo(() => {
    const updates = completionUpdates.filter((completion) => completion.completed_date >= rangeData.startDateKey && completion.completed_date <= rangeData.endDateKey);
    const updateKeys = new Set(updates.map((completion) => `${completion.habit_id}:${completion.completed_date}`));
    return [...rangeData.completions.filter((completion) => !updateKeys.has(`${completion.habit_id}:${completion.completed_date}`)), ...updates];
  }, [completionUpdates, rangeData]);

  const changeState = (dateKey: string, nextView = view) => {
    setSelectedDate(dateKey);
    setView(nextView);
    const params = new URLSearchParams(window.location.search);
    params.set('date', dateKey);
    params.set('view', nextView);
    window.history.pushState(null, '', `${pathname}?${params.toString()}`);
    const available = cache.current.find((item) => containsRange(item, dateKey, dateKey));
    if (available) onDateSelect?.(dateKey, available);
  };

  const breakDays = useMemo(() => new Set(rangeData.breakDays ?? []), [rangeData.breakDays]);
  // Days holding a done entry recorded late through a carry-over row: shown as a hollow done mark.
  const doneLateDates = useMemo(() => {
    const habitById = new Map(rangeData.habits.map((habit) => [habit.id, habit]));
    const dates = new Set<string>();
    for (const completion of completions) {
      const habit = completion.completed_late ? habitById.get(completion.habit_id) : undefined;
      if (habit && isHabitCompletionComplete(habit, completion)) dates.add(completion.completed_date);
    }
    return dates;
  }, [completions, rangeData.habits]);
  const showLateLegend = [...doneLateDates].some((dateKey) => dateKey >= visibleRange.startDateKey && dateKey <= visibleRange.endDateKey);
  // Completion lookups are indexed once per data change; each day then only adds its own assigned tasks.
  const progressIndex = useMemo(
    () => createDailyProgressIndex({ habits: rangeData.habits, completions, timeZone: rangeData.timeZone, breakDays }),
    [breakDays, completions, rangeData.habits, rangeData.timeZone],
  );
  const computeDay = useCallback((dateKey: string): CalendarDayView => {
    const signals = rangeData.signalsByDate[dateKey] ?? EMPTY_SIGNALS;
    const progress = calculateDailyProgressFromIndex({ dateKey, index: withDailyProgressDayTasks(progressIndex, signals.assignedTasks) });
    // Break days (future ones too) read "On break" whatever their progress.
    const tone = getCalendarTone(progress.completionPercentage, {
      isFuture: dateKey > todayKey,
      isToday: dateKey === todayKey,
      isBreak: breakDays.has(dateKey),
      failureThreshold: rangeData.failureThreshold,
    });
    return { progress, tone, style: toneStyle(tone.tone), indicators: indicatorLabels(signals) };
  }, [breakDays, progressIndex, rangeData.failureThreshold, rangeData.signalsByDate, todayKey]);
  // Every visible day is computed once per input change and shared by all views.
  const dayViews = useMemo(() => {
    const views = new Map<string, CalendarDayView>();
    for (let dateKey = visibleRange.startDateKey; dateKey <= visibleRange.endDateKey; dateKey = addCalendarDays(dateKey, 1)) views.set(dateKey, computeDay(dateKey));
    return views;
  }, [computeDay, visibleRange.endDateKey, visibleRange.startDateKey]);
  const dayFor = (dateKey: string) => dayViews.get(dateKey) ?? computeDay(dateKey);
  const weeklyLabelFor = (dateKey: string) => {
    const quotas = rangeData.habits.flatMap((habit) => {
      const quota = getWeeklyQuotaProgress(habit, completions, dateKey, rangeData.timeZone, breakDays);
      return quota ? [quota] : [];
    });
    if (!quotas.length) return null;
    const progress = quotas.filter((item) => !item.isBreakWeek);
    if (!progress.length) return 'Weekly on break';
    return `Weekly ${progress.reduce((sum, item) => sum + item.completed, 0)}/${progress.reduce((sum, item) => sum + item.target, 0)}`;
  };
  const changeStateRef = useRef(changeState);
  useEffect(() => { changeStateRef.current = changeState; });
  const selectMonthDate = useCallback((dateKey: string) => changeStateRef.current(dateKey, 'month'), []);
  const navigationLabel = selectedDate === todayKey ? 'Today' : formatCalendarDateKey(selectedDate, { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <section className="habit-calendar" data-testid="habit-calendar" aria-label="Calendar" aria-busy={loadingRange === visibleRangeKey || undefined}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex shrink-0 rounded-xl bg-[var(--secondary)] p-1" role="group" aria-label="Calendar view">
          {(['month', 'week', 'day'] as CalendarView[]).map((item) => (
            <button key={item} type="button" aria-pressed={view === item} onClick={() => changeState(selectedDate, item)} className={`interaction-target min-h-11 rounded-lg px-2.5 text-sm font-semibold capitalize sm:px-3 ${view === item ? 'bg-[var(--card)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{item[0].toUpperCase() + item.slice(1)}</button>
          ))}
        </div>
        <div className="flex min-w-[13rem] flex-1 basis-[13rem] items-center gap-1" aria-label={`${view} navigation`}>
          <button type="button" aria-label={`Previous ${view}`} onPointerEnter={() => prefetchRange(stepCalendarDate(selectedDate, view, -1))} onFocus={() => prefetchRange(stepCalendarDate(selectedDate, view, -1))} onClick={() => changeState(stepCalendarDate(selectedDate, view, -1))} className="interaction-target h-11 w-11 shrink-0 rounded-xl text-xl">‹</button>
          <Link data-testid="calendar-navigation-label" href={`/day/${selectedDate}`} className="interaction-target inline-flex min-h-11 min-w-0 flex-1 items-center justify-center truncate rounded-xl px-1 text-center text-sm font-semibold">{navigationLabel}</Link>
          <button type="button" aria-label={`Next ${view}`} onPointerEnter={() => prefetchRange(stepCalendarDate(selectedDate, view, 1))} onFocus={() => prefetchRange(stepCalendarDate(selectedDate, view, 1))} onClick={() => changeState(stepCalendarDate(selectedDate, view, 1))} className="interaction-target h-11 w-11 shrink-0 rounded-xl text-xl">›</button>
        </div>
      </div>

      {!hasVisibleData ? (
        <div className="flex min-h-64 items-center justify-center rounded-2xl bg-[var(--secondary)] p-4 text-sm text-[var(--muted-foreground)]" role="status" aria-live="polite">
          {failedRange === visibleRangeKey ? <div className="text-center"><p>Calendar data could not be updated.</p><button type="button" onClick={() => setReloadAttempt((value) => value + 1)} className="interaction-target mt-3 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 font-semibold">Try again</button></div> : 'Loading calendar…'}
        </div>
      ) : view === 'month' ? (
        <MonthGrid start={visibleRange.startDateKey} end={visibleRange.endDateKey} selectedDate={selectedDate} todayKey={todayKey} onSelect={selectMonthDate} dayViews={dayViews} threshold={rangeData.failureThreshold} doneLateDates={doneLateDates} />
      ) : view === 'week' ? (
        <div className="grid gap-2">
          {days.map((dateKey) => <CalendarSummary key={dateKey} dateKey={dateKey} selectedDate={selectedDate} todayKey={todayKey} {...dayFor(dateKey)} weeklyLabel={weeklyLabelFor(dateKey)} threshold={rangeData.failureThreshold} doneLate={doneLateDates.has(dateKey)} href={`/day/${dateKey}`} />)}
        </div>
      ) : (
        <CalendarSummary dateKey={selectedDate} selectedDate={selectedDate} todayKey={todayKey} {...dayFor(selectedDate)} weeklyLabel={weeklyLabelFor(selectedDate)} threshold={rangeData.failureThreshold} doneLate={doneLateDates.has(selectedDate)} />
      )}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--muted-foreground)]">
        <LegendSwatch className="calendar-legend__gradient" label={`${rangeData.failureThreshold}% through complete`} />
        <LegendSwatch className="calendar-legend__low" label={`Under ${rangeData.failureThreshold}%`} />
        <LegendSwatch className="calendar-legend__neutral" label="Upcoming or no applicable items" />
        {breakDays.size > 0 && <LegendSwatch className="calendar-tone--break" label="On break" />}
        {showLateLegend && <span className="flex items-center gap-1.5"><span className="calendar-late-mark" aria-hidden="true" /><span>Done late</span></span>}
      </div>
    </section>
  );
}

const MonthGrid = memo(function MonthGrid({ start, end, selectedDate, todayKey, onSelect, dayViews, threshold, doneLateDates }: {
  start: string; end: string; selectedDate: string; todayKey: string; onSelect: (dateKey: string) => void; doneLateDates: ReadonlySet<string>;
  dayViews: ReadonlyMap<string, CalendarDayView>; threshold: number;
}) {
  const dates: string[] = [];
  for (let date = start; date <= end; date = addCalendarDays(date, 1)) dates.push(date);
  const selectedMonth = selectedDate.slice(0, 7);
  return <div>
    <div className="calendar-month__weekdays" aria-hidden="true">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
    <div className="calendar-month" role="grid" aria-label={formatCalendarDateKey(selectedDate, { month: 'long', year: 'numeric' })}>
      {dates.map((dateKey) => {
        const { progress, tone, style, indicators } = dayViews.get(dateKey) as CalendarDayView;
        const doneLate = doneLateDates.has(dateKey);
        const label = `${formatCalendarDateKey(dateKey, { weekday: 'long', day: 'numeric', month: 'long' })}. ${getCalendarStatusLabel(tone.status, threshold)}${tone.status === 'break' ? '' : `. ${progress.completionPercentage === null ? 'No applicable items' : `${progress.completionRate}% complete`}`}${doneLate ? '. Done late' : ''}${indicators.length ? `. ${indicators.join(', ')}` : ''}`;
        return <button key={dateKey} type="button" role="gridcell" aria-label={label} aria-selected={dateKey === selectedDate} aria-current={dateKey === todayKey ? 'date' : undefined} onClick={() => onSelect(dateKey)} style={style} className={`calendar-month__day calendar-tone--${tone.status} ${doneLate ? 'calendar-month__day--late' : ''} ${dateKey.slice(0, 7) !== selectedMonth ? 'calendar-month__day--neighbor' : ''}`}>
          {doneLate && <span className="calendar-late-mark" title="Done late" aria-hidden="true" />}
          <span className="calendar-month__number">{Number(dateKey.slice(8))}</span>
          <span className="calendar-month__percent">{progress.completionPercentage === null ? '—' : `${progress.completionRate}%`}</span>
          {(indicators.length > 0 || dateKey === todayKey) && <span className="calendar-month__markers" aria-hidden="true">{dateKey === todayKey ? '•' : ''}{indicators.length ? ` +${indicators.length}` : ''}</span>}
        </button>;
      })}
    </div>
  </div>;
});

function CalendarSummary({ dateKey, selectedDate, todayKey, progress, tone, style, indicators, weeklyLabel, threshold, doneLate = false, href }: {
  dateKey: string; selectedDate: string; todayKey: string; progress: DailyProgress; tone: ReturnType<typeof getCalendarTone>; style: CSSProperties; indicators: string[]; weeklyLabel: string | null; threshold: number; doneLate?: boolean; href?: string;
}) {
  const className = `calendar-summary calendar-tone--${tone.status} ${doneLate ? 'calendar-summary--late' : ''} ${dateKey === selectedDate ? 'calendar-summary--selected' : ''}`;
  const content = <>
    <div className="min-w-0"><p className="truncate text-sm font-semibold">{formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' })}{dateKey === todayKey ? ' · Today' : ''}</p><p className="flex min-w-0 items-center gap-1.5 text-xs opacity-80"><span className="truncate">{getCalendarStatusLabel(tone.status, threshold)}{indicators.length ? ` · ${indicators.join(', ')}` : ''}</span>{doneLate && <span className="inline-flex shrink-0 items-center gap-1" title="Done late"><span className="calendar-late-mark" aria-hidden="true" />Done late</span>}</p></div>
    <div className="shrink-0 text-right tabular-nums"><p className="font-semibold">{progress.completionPercentage === null ? '—' : `${progress.completionRate}%`}</p><p className="text-xs opacity-80">{tone.status === 'break' ? weeklyLabel ?? '' : `${progress.completed}/${progress.scheduled}${weeklyLabel ? ` · ${weeklyLabel}` : ''}`}</p></div>
  </>;
  return href ? <Link href={href} style={style} aria-current={dateKey === todayKey ? 'date' : undefined} className={className}>{content}</Link> : <div style={style} aria-current={dateKey === todayKey ? 'date' : undefined} className={className}>{content}</div>;
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return <span className="flex items-center gap-1.5"><span className={`h-3 w-6 rounded border ${className}`} aria-hidden="true" /><span>{label}</span></span>;
}
