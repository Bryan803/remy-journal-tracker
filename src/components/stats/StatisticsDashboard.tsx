import { Select } from '@/components/ui/Select';
import { format, parseISO } from 'date-fns';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import type { Category, HabitCompletion } from '@/types/database';
import type { StatisticsAnalyticsModel, StatisticsHabit, StatisticsScope } from '@/lib/stats';
import { getCalendarTone } from '@/lib/calendar-tone';
import '@/components/calendar/calendar.css';

interface StatisticsDashboardProps {
  model: StatisticsAnalyticsModel;
  habits: readonly StatisticsHabit[];
  categories: readonly Pick<Category, 'id' | 'name' | 'color'>[];
  privacyLocked: boolean;
  habitEntryLog: { habit: StatisticsHabit; entries: HabitCompletion[]; timeZone: string } | null;
  todayDateKey: string;
  failureThreshold: number;
  /** 24-element array (hour 0–23) of when completions happen over the current range, in the profile time zone. */
  completionsByHour?: readonly number[];
}

const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function StatisticsDashboard({ model, habits, categories, privacyLocked, habitEntryLog, todayDateKey, failureThreshold, completionsByHour }: StatisticsDashboardProps) {
  const rangeLabel = `${formatDate(model.range.startDateKey)}–${formatDate(model.range.endDateKey)}`;
  // Weekly habits have results but no daily schedule, so the per-day charts can be empty on their own.
  const hasDaily = model.totalScheduled > 0;
  const hasData = hasDaily || model.habits.length > 0;
  const trendPath = model.rollingAverage.map((rate, index) => rate === null ? '' : `${index > 0 && model.rollingAverage[index - 1] !== null ? 'L' : 'M'} ${index * 10 + 5} ${100 - rate}`).join(' ');

  return (
    <div className="@container/stats mx-auto max-w-6xl [overflow-wrap:anywhere] px-1 py-3 sm:px-2 sm:py-6">
      <StatisticsHero model={model} habits={habits} categories={categories} rangeLabel={rangeLabel} completionsByHour={completionsByHour} />

      {privacyLocked && (
        <p className="mb-6 rounded-2xl border border-[var(--warning)] bg-[var(--warning-soft)] px-4 py-3 text-sm leading-6 text-[var(--foreground)]" role="status">
          Private habits are hidden while your privacy lock is on. Unlock privacy to include them in these results.
        </p>
      )}

      <p className="mb-4 text-sm text-[var(--muted-foreground)]" aria-live="polite">
        Showing {scopeLabel(model.scope)} for {rangeLabel}.
      </p>

      {habitEntryLog && <HabitEntryLog {...habitEntryLog} />}

      {!hasData ? (
        <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 text-center shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
          <h2 className="text-xl font-semibold">No scheduled habits in this view</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Try a broader range or scope, or create a habit with a schedule to begin seeing patterns.</p>
        </section>
      ) : (
        <>
          <div className={`mb-8 grid grid-cols-1 gap-6 ${hasDaily ? 'lg:@min-[50rem]/stats:grid-cols-[1.6fr_1fr_1fr] lg:items-start' : ''}`}>
            {hasDaily && <><section className="min-w-0 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="trend-title">
              <h2 id="trend-title" className="text-xl font-semibold">Daily habit completion</h2>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">{model.comparison.currentRate}% complete{model.comparison.percentagePointDelta === null ? '; no comparable prior period.' : ` · ${formatDelta(model.comparison.percentagePointDelta)} from the prior period`}</p>
              <div className="mt-5 overflow-x-auto"><div style={{ '--days': model.daily.length } as CSSProperties} className="habit-calendar relative min-w-[calc(var(--days)*.5rem)]" role="img" aria-label={`Daily completion bars and rolling seven-day completion rate for ${rangeLabel}. ${trendSummary(model)}`}>
                <div className="grid h-40 grid-cols-[repeat(var(--days),minmax(0,1fr))] items-end gap-px [&>:nth-child(5n+3)>span]:visible">
                  {model.daily.map((day) => <TrendBar key={day.date} date={day.date} rate={day.completionRate} scheduled={day.scheduled} completed={day.completed} isBreak={day.isBreak} todayDateKey={todayDateKey} failureThreshold={failureThreshold} />)}
                </div>
                <svg className="pointer-events-none absolute inset-x-0 top-0 h-[calc(100%-1.25rem)] w-full overflow-visible" viewBox={`0 0 ${model.daily.length * 10} 100`} preserveAspectRatio="none" aria-hidden="true"><path d={trendPath} fill="none" stroke="var(--foreground)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" /></svg>
              </div></div>
              <p className="mt-3 text-xs text-[var(--muted-foreground)]"><span className="mr-2 inline-block w-5 border-t-2 border-[var(--foreground)] align-middle" aria-hidden="true" />Rolling 7-day average; early points use available days.</p>
              <ChartTable caption="Daily completion data" rows={model.daily.map((day, index) => [formatDate(day.date), `${day.completed}/${day.scheduled}`, day.scheduled === 0 ? 'No habits scheduled' : `${day.completionRate}%`, model.rollingAverage[index] === null ? '—' : `${model.rollingAverage[index]}%`])} headers={['Date', 'Completed', 'Rate', '7-day average']} />
            </section>

            <section className="min-w-0 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="weekday-title">
              <h2 id="weekday-title" className="text-xl font-semibold">Weekday pattern</h2>
              <div className="mt-5 grid grid-cols-[repeat(7,minmax(1.75rem,1fr))] gap-px overflow-x-auto" role="img" aria-label={weekdaySummary(model)}>
                {model.weekday.map((day) => <WeekdayColumn key={day.weekday} weekday={day.weekday} rate={day.completionRate} scheduled={day.scheduled} completed={day.completed} />)}
              </div>
              <ChartTable caption="Weekday completion data" headers={['Weekday', 'Completed', 'Rate']} rows={model.weekday.map((day) => [weekdayNames[day.weekday], `${day.completed}/${day.scheduled}`, day.completionRate === null ? 'No habits scheduled' : `${day.completionRate}%`])} />
            </section></>}

            <section className="min-w-0 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="callouts-title">
              <h2 id="callouts-title" className="text-xl font-semibold">Best and needs attention</h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:@min-[50rem]/stats:grid-cols-1">
                <div><h3 className="text-sm font-semibold">Best</h3><HabitCallouts habits={model.topHabits} empty="No scheduled habits yet." /></div>
                <div><h3 className="text-sm font-semibold">Needs attention</h3><HabitCallouts habits={model.habitsNeedingAttention} empty="All scheduled habits are complete." /></div>
              </div>
            </section>
          </div>

          <div className={`mb-8 grid gap-6 ${hasDaily ? 'lg:@min-[50rem]/stats:grid-cols-2' : ''}`}>
            {hasDaily && <section className="min-w-0 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="heatmap-title">
              <h2 id="heatmap-title" className="text-xl font-semibold">Completion calendar</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Each cell shows a date and its rate. A dash means no habit was scheduled; private habits are excluded while locked.</p>
              <div className="habit-calendar mt-4 grid grid-cols-[repeat(7,minmax(2.25rem,1fr))] gap-1.5 overflow-x-auto" role="list" aria-label={`Completion calendar for ${rangeLabel}`}>
                {model.daily.map((day) => <HeatmapCell key={day.date} date={day.date} rate={day.completionRate} scheduled={day.scheduled} completed={day.completed} isBreak={day.isBreak} todayDateKey={todayDateKey} failureThreshold={failureThreshold} />)}
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--muted-foreground)]" aria-label="Completion calendar legend"><span><b className="text-[var(--foreground)]">Green</b> complete</span><span><b className="text-[var(--foreground)]">Yellow–green</b> {failureThreshold}–99%</span><span><b className="text-[var(--foreground)]">Red</b> below {failureThreshold}%</span><span><b className="text-[var(--foreground)]">—</b> no scheduled habit</span>{model.daily.some((day) => day.isBreak) && <span><b className="text-[var(--foreground)]">Dashed</b> on break</span>}{privacyLocked && <span><b className="text-[var(--foreground)]">Private</b> hidden</span>}</div>
              <ChartTable caption="Completion calendar data" headers={['Date', 'Completed', 'State']} rows={model.daily.map((day) => [formatDate(day.date), `${day.completed}/${day.scheduled}`, day.scheduled === 0 ? 'No habits scheduled' : day.completionRate === 0 ? 'None complete' : `${day.completionRate}% complete`])} />
            </section>}

            <section className="min-w-0 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6" aria-labelledby="streak-title"><h2 id="streak-title" className="text-xl font-semibold">Streak overview</h2><p className="mt-2 text-sm text-[var(--muted-foreground)]">{model.habits.filter((habit) => habit.currentStreak > 0).length} of {model.habits.length} habits have an active streak.</p><ul className="mt-4 max-h-80 divide-y divide-[var(--border)] overflow-y-auto overscroll-contain pr-1">{model.habits.map((habit) => <li key={habit.habitId} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><Link href={`/stats?scope=habit:${habit.habitId}`} className="min-w-0 break-words font-medium text-[var(--primary-text)] underline-offset-2 hover:underline">{habit.habitName}</Link><span className="shrink-0 tabular-nums">{habit.currentStreak} current · {habit.longestStreak} longest {habit.scheduleType === 'times_per_week' ? 'weeks' : 'days'}</span></li>)}</ul></section>
          </div>

          <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="category-title">
            <h2 id="category-title" className="text-xl font-semibold">Category breakdown</h2>
            {model.categories.length === 0 ? <p className="mt-4 text-sm text-[var(--muted-foreground)]">No categories have scheduled habits in this view.</p> : <div className="mt-5 space-y-4">{model.categories.map((category) => <CategoryRow key={category.id ?? 'uncategorized'} category={category} />)}</div>}
            <ChartTable caption="Category completion data" headers={['Category', 'Completed', 'Rate']} rows={model.categories.map((category) => [category.name, `${category.completed}/${category.scheduled}`, category.completionRate === null ? 'No habits scheduled' : `${category.completionRate}%`])} />
          </section>

          <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="habit-title">
            <h2 id="habit-title" className="text-xl font-semibold">Per-habit results</h2>
            <div className="mt-5 max-h-96 space-y-3 overflow-y-auto overscroll-contain pr-1 sm:hidden">{model.habits.map((habit) => <HabitCard key={habit.habitId} habit={habit} />)}</div>
            <div className="mt-5 hidden max-h-[28rem] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] sm:block"><table className="w-full text-left text-sm"><thead className="sticky top-0 z-10 bg-[var(--secondary)] text-[var(--muted-foreground)]"><tr><th className="px-4 py-3 font-medium">Habit</th><th className="px-4 py-3 font-medium">Completed</th><th className="px-4 py-3 font-medium">Rate</th><th className="px-4 py-3 font-medium">Target comparison</th></tr></thead><tbody>{model.habits.map((habit) => <tr key={habit.habitId} className="border-t border-[var(--border)]"><td className="px-4 py-3 font-medium"><Link href={`/stats?scope=habit:${habit.habitId}`} className="text-[var(--primary-text)] underline-offset-2 hover:underline">{habit.habitName}</Link><span className="mt-0.5 block text-xs font-normal text-[var(--muted-foreground)]">{habit.category?.name ?? 'Uncategorized'}</span></td><td className="px-4 py-3 tabular-nums">{habit.totalCompleted}/{habit.totalScheduled}</td><td className="px-4 py-3 tabular-nums">{habit.completionRate}%</td><td className="px-4 py-3">{targetComparisonText(habit.targetComparison)}</td></tr>)}</tbody></table></div>
          </section>

          {model.numericTrackers.length > 0 && <NumericTrackerTrends model={model} />}

        </>
      )}

      <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--secondary)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.04)] sm:p-6" aria-labelledby="tasks-title">
        <h2 id="tasks-title" className="text-xl font-semibold">Day tasks</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Day tasks keep their own assignment history and are not included in habit streaks or the charts above.</p>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4"><TaskMetric label="Completed" value={`${model.dayTasks.completed}/${model.dayTasks.assigned}`} /><TaskMetric label="Same-day" value={String(model.dayTasks.sameDayCompleted)} /><TaskMetric label="Finished late" value={String(model.dayTasks.completedLate)} /><TaskMetric label="Open carryover" value={String(model.dayTasks.openCarryover)} /></dl>
        {model.listTasks === null ? (
          <p className="mt-4 text-sm text-[var(--muted-foreground)]"><span className="font-medium text-[var(--foreground)]">Tasks completed: unavailable</span></p>
        ) : (
          <p className="mt-4 text-sm text-[var(--muted-foreground)]"><span className="font-medium text-[var(--foreground)]">Tasks completed: <span className="tabular-nums">{model.listTasks.completed}</span></span>{model.listTasks.previousCompleted === null ? '' : <> · <span className="tabular-nums">{formatCountDelta(model.listTasks.completed - model.listTasks.previousCompleted)}</span> from the prior period</>}</p>
        )}
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{model.dayTasks.averageDaysLate === null ? 'No late task completions in this range.' : `Late completions averaged ${model.dayTasks.averageDaysLate} days after assignment.`}{model.dayTasks.oldestOpenCarryoverDays === null ? '' : ` Oldest open carryover: ${model.dayTasks.oldestOpenCarryoverDays} days.`}</p>
      </section>
    </div>
  );
}

function StatisticsHero({ model, habits, categories, rangeLabel, completionsByHour }: Pick<StatisticsDashboardProps, 'habits' | 'categories'> & { model: StatisticsAnalyticsModel; rangeLabel: string; completionsByHour?: readonly number[] }) {
  const selectedScope = scopeValue(model.scope);
  const presets: { value: string; label: string }[] = [
    { value: '7', label: '7' },
    { value: '30', label: '30' },
    { value: '90', label: '90' },
    { value: 'custom', label: 'Custom' },
  ];
  return (
    <section className="mb-6 rounded-3xl bg-[var(--hero)] px-5 py-6 text-[var(--hero-foreground)] sm:px-8 sm:py-7" aria-label="Statistics summary">
      <div className="grid min-w-0 gap-6 lg:@min-[50rem]/stats:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold text-[var(--hero-foreground)]">Statistics</h1>
          <p className="mt-2 text-sm text-[var(--hero-muted)]">Showing {scopeLabel(model.scope)} · {rangeLabel}</p>
          <p className="mt-4 text-5xl font-bold leading-none tracking-tight tabular-nums" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>{model.completionRate === null ? '—' : `${model.completionRate}%`}</p>
          <p className="mt-2 text-sm text-[var(--hero-muted)]"><span className="tabular-nums">{model.totalCompleted} of {model.totalScheduled}</span> completed{model.comparison.percentagePointDelta === null ? '' : <> · <span className="font-semibold text-[var(--done)] tabular-nums">{formatDelta(model.comparison.percentagePointDelta)}</span></>}</p>
        </div>

        <TypicalDayRing completionsByHour={completionsByHour} />

        <StatisticsFilters model={model} habits={habits} categories={categories} selectedScope={selectedScope} presets={presets} />
      </div>
    </section>
  );
}

function TypicalDayRing({ completionsByHour }: { completionsByHour?: readonly number[] }) {
  const hours = completionsByHour && completionsByHour.length === 24 ? completionsByHour : null;
  const total = hours ? hours.reduce((sum, count) => sum + count, 0) : 0;
  const max = hours ? Math.max(...hours) : 0;
  const cx = 110;
  const cy = 110;
  const r = 74;
  // Each hour occupies 15°, clockwise starting at the top (12am at -90°).
  const arcs = hours && max > 0
    ? hours.map((count, hour) => {
        if (count === 0) return null;
        const startAngle = hour * 15 - 90;
        const endAngle = startAngle + 15;
        const [x1, y1] = polar(cx, cy, r, startAngle);
        const [x2, y2] = polar(cx, cy, r, endAngle);
        return { hour, count, d: `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`, opacity: 0.35 + 0.65 * (count / max) };
      }).filter((arc): arc is NonNullable<typeof arc> => arc !== null)
    : [];
  const topHours = hours
    ? hours.map((count, hour) => ({ hour, count })).filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count).slice(0, 3)
    : [];
  const sentence = total === 0
    ? 'No completion times are recorded for this range.'
    : `Completions cluster around ${topHours.map((entry) => formatHourLabel(entry.hour)).join(', ')}.`;
  const ticks = [-90, 0, 90, 180];
  return (
    <div className="flex flex-col items-center gap-2">
      <svg width="200" height="200" viewBox="0 0 220 220" className="h-44 w-44 max-w-full sm:h-48 sm:w-48" aria-hidden="true" focusable="false">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgb(255 255 255 / 12%)" strokeWidth="16" />
        {ticks.map((angle) => { const [ox, oy] = polar(cx, cy, r + 7, angle); const [ix, iy] = polar(cx, cy, r - 1, angle); return <line key={angle} x1={ox} y1={oy} x2={ix} y2={iy} stroke="var(--hero-muted)" strokeWidth="2" />; })}
        {arcs.map((arc) => <path key={arc.hour} d={arc.d} fill="none" stroke="var(--done)" strokeWidth="16" strokeLinecap="butt" opacity={arc.opacity} />)}
        <text x={cx} y="21" textAnchor="middle" fill="var(--hero-muted)" fontSize="11" fontFamily="'Plus Jakarta Sans', sans-serif">12a</text>
        <text x="205" y="114" textAnchor="middle" fill="var(--hero-muted)" fontSize="11" fontFamily="'Plus Jakarta Sans', sans-serif">6a</text>
        <text x={cx} y="212" textAnchor="middle" fill="var(--hero-muted)" fontSize="11" fontFamily="'Plus Jakarta Sans', sans-serif">12p</text>
        <text x="15" y="114" textAnchor="middle" fill="var(--hero-muted)" fontSize="11" fontFamily="'Plus Jakarta Sans', sans-serif">6p</text>
        <text x={cx} y="104" textAnchor="middle" fill="var(--hero-foreground)" fontSize="14" fontFamily="'Plus Jakarta Sans', sans-serif" fontWeight="600">Typical</text>
        <text x={cx} y="122" textAnchor="middle" fill="var(--hero-muted)" fontSize="12" fontFamily="'Plus Jakarta Sans', sans-serif">day</text>
      </svg>
      <span className="text-xs text-[var(--hero-muted)]">When you complete habits</span>
      <p className="sr-only">{sentence}</p>
    </div>
  );
}

function StatisticsFilters({ model, habits, categories, selectedScope, presets }: Pick<StatisticsDashboardProps, 'habits' | 'categories'> & { model: StatisticsAnalyticsModel; selectedScope: string; presets: { value: string; label: string }[] }) {
  return (
    <form action="/stats" className="flex min-w-0 flex-col gap-3 lg:items-end" aria-label="Statistics filters">
      <div className="flex min-w-0 flex-wrap rounded-xl border border-white/15 bg-white/10 p-1" role="group" aria-label="Date range">
        {presets.map((preset) => { const active = model.range.preset === preset.value; return <button key={preset.value} type="submit" name="range" value={preset.value} aria-pressed={active} className={`min-h-11 flex-1 whitespace-nowrap rounded-lg px-2 text-sm font-semibold tabular-nums ${active ? 'bg-[var(--card)] text-[var(--foreground)]' : 'text-[var(--hero-foreground)]'}`}>{preset.label}</button>; })}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
        <label className="grid min-w-0 gap-1 text-xs font-medium text-[var(--hero-muted)]"><span className="sr-only">Habit scope</span><Select name="scope" defaultValue={selectedScope} aria-label="Habit scope" className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-white/15 bg-white/10 px-3 text-sm font-normal text-[var(--hero-foreground)]"><option value="all">All habits</option><optgroup label="Habits">{habits.map((habit) => <option key={habit.id} value={`habit:${habit.id}`}>{habit.name}</option>)}</optgroup>{categories.length > 0 && <optgroup label="Categories">{categories.map((category) => <option key={category.id} value={`category:${category.id}`}>{category.name}</option>)}</optgroup>}</Select></label>
        <button type="submit" name="range" value={model.range.preset} className="min-h-11 min-w-0 rounded-xl bg-[var(--hero-action)] px-4 py-2 text-sm font-semibold text-[var(--hero-action-foreground)] shadow-sm">Apply</button>
      </div>
      {model.range.preset === 'custom' && (
        <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2 lg:w-full">
          <legend className="text-xs font-medium text-[var(--hero-muted)]">Custom range <span className="font-normal">(up to 366 days)</span></legend>
          <label className="grid min-w-0 gap-1 text-xs text-[var(--hero-muted)]">Start date<input name="start" type="date" defaultValue={model.range.startDateKey} className="min-h-11 min-w-0 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-[var(--hero-foreground)]" /></label>
          <label className="grid min-w-0 gap-1 text-xs text-[var(--hero-muted)]">End date<input name="end" type="date" defaultValue={model.range.endDateKey} className="min-h-11 min-w-0 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-[var(--hero-foreground)]" /></label>
        </fieldset>
      )}
    </form>
  );
}

function TrendBar({ date, rate, scheduled, completed, isBreak = false, todayDateKey, failureThreshold }: { date: string; rate: number; scheduled: number; completed: number; isBreak?: boolean; todayDateKey: string; failureThreshold: number }) { const empty = scheduled === 0; const tone = getCalendarTone(empty ? null : rate, { isFuture: date > todayDateKey, isToday: date === todayDateKey, isBreak, failureThreshold }); if (tone.status === 'break') return <div className="@container/bar flex h-full min-w-0 flex-col justify-end gap-1" title={`${formatDate(date)}: On break${completed > 0 ? `, ${completed} done` : ''}`}><div className="calendar-tone--break h-full rounded-t-sm border"></div><span className="h-[15px] w-max shrink-0 self-center text-center text-[10px] @max-[14px]/bar:invisible text-[var(--muted-foreground)]" aria-hidden="true">{format(parseISO(date), 'd')}</span></div>; const color = empty || tone.status === 'rest' || tone.status === 'future' ? 'bg-[var(--secondary)]' : tone.status === 'low' ? 'bg-[var(--danger)]' : tone.status === 'complete' ? 'bg-[var(--success)]' : rate === 0 ? 'bg-[var(--secondary)]' : 'bg-[var(--warning)]'; return <div className="@container/bar flex h-full min-w-0 flex-col justify-end gap-1" title={`${formatDate(date)}: ${completed}/${scheduled}${empty ? ', no habits scheduled' : ` (${rate}%)`}`}><div className={`min-h-1 rounded-t-sm ${color}`} style={{ height: empty ? '4px' : `${Math.max(rate, 5)}%` }} /><span className="h-[15px] w-max shrink-0 self-center text-center text-[10px] @max-[14px]/bar:invisible text-[var(--muted-foreground)]" aria-hidden="true">{format(parseISO(date), 'd')}</span></div>; }
function WeekdayColumn({ weekday, rate, scheduled, completed }: { weekday: number; rate: number | null; scheduled: number; completed: number }) { const color = rate === null ? 'bg-[var(--secondary)]' : rate >= 100 ? 'bg-[var(--success)]' : rate === 0 ? 'bg-[var(--secondary)]' : rate < 65 ? 'bg-[var(--danger)]' : 'bg-[var(--warning)]'; return <div className="min-w-0 text-center" title={`${weekdayNames[weekday]}: ${completed}/${scheduled}${rate === null ? ', no habits scheduled' : ` (${rate}%)`}`}><div className="flex h-28 items-end"><div className={`w-full rounded-t-lg ${color}`} style={{ height: rate === null ? '4px' : `${Math.max(rate, 8)}%` }} /></div><p className="mt-2 text-xs font-medium text-[var(--muted-foreground)]">{weekdayNames[weekday].slice(0, 3)}</p><p className="mt-1 text-xs tabular-nums">{rate === null ? '—' : `${rate}%`}</p></div>; }
function HeatmapCell({ date, rate, scheduled, completed, isBreak = false, todayDateKey, failureThreshold }: { date: string; rate: number; scheduled: number; completed: number; isBreak?: boolean; todayDateKey: string; failureThreshold: number }) { const label = isBreak ? `${formatDate(date)}: On break${completed > 0 ? `, ${completed} done` : ''}` : `${formatDate(date)}: ${completed} of ${scheduled} habits completed${scheduled === 0 ? '; no habit scheduled' : `; ${rate}%`}`; const tone = getCalendarTone(scheduled ? rate : null, { isFuture: date > todayDateKey, isToday: date === todayDateKey, isBreak, failureThreshold }); const green = Math.round((tone.tone ?? 0) * 1000) / 10; const style = tone.tone === null ? undefined : { background: `color-mix(in oklch, var(--calendar-progress-start) ${100 - green}%, var(--calendar-progress-end) ${green}%)` }; return <div role="listitem" className={`calendar-tone--${tone.status} flex aspect-square min-h-9 items-center justify-center rounded-lg border text-xs font-semibold tabular-nums`} style={style} aria-label={label} title={label}>{isBreak ? (completed > 0 ? completed : '—') : scheduled === 0 ? '—' : rate}</div>; }
function CategoryRow({ category }: { category: StatisticsAnalyticsModel['categories'][number] }) { const rate = category.completionRate ?? 0; return <div><div className="flex items-center justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2 font-medium"><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]" style={category.color ? { backgroundColor: category.color } : undefined} />{category.name}</span><span className="shrink-0 tabular-nums">{category.completed}/{category.scheduled} · {category.completionRate ?? '—'}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--secondary)]" aria-label={`${category.name}: ${category.completionRate ?? 'no scheduled habits'} completion rate`}><div className="h-full rounded-full bg-[var(--success)]" style={{ width: `${rate}%` }} /></div></div>; }
function HabitCard({ habit }: { habit: StatisticsAnalyticsModel['habits'][number] }) { return <div className="rounded-2xl border border-[var(--border)] p-4"><div className="flex justify-between gap-3"><div><Link href={`/stats?scope=habit:${habit.habitId}`} className="font-medium text-[var(--primary-text)] underline-offset-2 hover:underline">{habit.habitName}</Link><p className="mt-1 text-xs text-[var(--muted-foreground)]">{habit.category?.name ?? 'Uncategorized'}</p></div><span className="shrink-0 font-semibold tabular-nums">{habit.completionRate}%</span></div><p className="mt-3 text-sm">{habit.totalCompleted}/{habit.totalScheduled} complete</p><p className="mt-1 text-sm text-[var(--muted-foreground)]">{targetComparisonText(habit.targetComparison)}</p></div>; }
function HabitCallouts({ habits, empty }: { habits: StatisticsAnalyticsModel['topHabits']; empty: string }) { return habits.length ? <ul className="mt-2 space-y-2">{habits.map((habit) => <li key={habit.habitId} className="flex justify-between gap-2 text-sm"><Link href={`/stats?scope=habit:${habit.habitId}`} className="min-w-0 truncate text-[var(--primary-text)] underline-offset-2 hover:underline">{habit.habitName}</Link><span className="shrink-0 tabular-nums">{habit.completionRate}%</span></li>)}</ul> : <p className="mt-2 text-sm text-[var(--muted-foreground)]">{empty}</p>; }
function HabitEntryLog({ habit, entries, timeZone }: NonNullable<StatisticsDashboardProps['habitEntryLog']>) { return <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="entry-log-title"><h2 id="entry-log-title" className="text-xl font-semibold">{habit.name} entry log</h2><p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Every saved daily entry, newest first.</p>{entries.length === 0 ? <p className="py-6 text-center text-sm text-[var(--muted-foreground)]">No entries yet.</p> : <div role="region" tabIndex={0} aria-label={`${habit.name} entries`} className="mt-5 max-h-[28rem] overflow-y-auto overscroll-contain rounded-xl px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"><ol className="divide-y divide-[var(--border)]">{entries.map((entry) => <li key={entry.id} className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[minmax(8rem,0.75fr)_minmax(11rem,1fr)_minmax(8rem,0.75fr)_minmax(12rem,1.5fr)]"><EntryField label="Date" value={formatEntryDate(entry.completed_date)} /><EntryField label="Completed" value={formatEntryTimestamp(entry.completed_at, timeZone)} /><EntryField label="Value" value={formatEntryValue(habit, entry)} /><EntryField label="Note" value={entry.note?.trim() || '—'} preserveWhitespace /></li>)}</ol></div>}</section>; }
function EntryField({ label, value, preserveWhitespace = false }: { label: string; value: string; preserveWhitespace?: boolean }) { return <div className="min-w-0"><p className="text-xs font-medium text-[var(--muted-foreground)]">{label}</p><p className={`mt-1 break-words text-sm ${preserveWhitespace ? 'whitespace-pre-wrap' : ''}`}>{value}</p></div>; }
function NumericTrackerTrends({ model }: { model: StatisticsAnalyticsModel }) { return <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6" aria-labelledby="numeric-trackers-title"><h2 id="numeric-trackers-title" className="text-xl font-semibold">Recorded value trends</h2><p className="mt-2 text-sm text-[var(--muted-foreground)]">Each chart follows saved values over the selected range; negative values and zero are retained.</p><div className="mt-5 grid gap-4 lg:@min-[50rem]/stats:grid-cols-2">{model.numericTrackers.map((tracker) => <NumericTrackerCard key={tracker.habitId} tracker={tracker} />)}</div></section>; }
function NumericTrackerCard({ tracker }: { tracker: StatisticsAnalyticsModel['numericTrackers'][number] }) { const values = tracker.points.map((point) => point.value); const span = tracker.maximum - tracker.minimum || 1; const coordinates = tracker.points.map((point, index) => `${tracker.points.length === 1 ? 50 : (index / (tracker.points.length - 1)) * 100},${34 - ((point.value - tracker.minimum) / span) * 28}`).join(' '); return <article className="rounded-2xl border border-[var(--border)] p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{tracker.habitName}</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">{values.length} saved {values.length === 1 ? 'value' : 'values'}</p></div><p className="text-right"><span className="block text-xs text-[var(--muted-foreground)]">Latest</span><span className="font-semibold tabular-nums">{formatNumberUnit(tracker.latest, tracker.unit)}</span></p></div><svg viewBox="0 0 100 40" className="mt-4 h-28 w-full overflow-visible" role="img" aria-label={`${tracker.habitName} values range from ${formatNumberUnit(tracker.minimum, tracker.unit)} to ${formatNumberUnit(tracker.maximum, tracker.unit)}; latest ${formatNumberUnit(tracker.latest, tracker.unit)}.`}><line x1="0" x2="100" y1="34" y2="34" stroke="currentColor" className="text-[var(--border)]" vectorEffect="non-scaling-stroke" /><polyline points={coordinates} fill="none" stroke="currentColor" className="text-[var(--success)]" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />{tracker.points.map((point, index) => { const [x, y] = coordinates.split(' ')[index].split(','); return <circle key={`${point.date}:${index}`} cx={x} cy={y} r="1.8" fill="currentColor" className="text-[var(--success)]"><title>{`${formatDate(point.date)}: ${formatNumberUnit(point.value, tracker.unit)}`}</title></circle>; })}</svg><dl className="mt-3 grid grid-cols-3 gap-2 text-center"><TaskMetric label="Average" value={formatNumberUnit(tracker.average, tracker.unit)} /><TaskMetric label="Minimum" value={formatNumberUnit(tracker.minimum, tracker.unit)} /><TaskMetric label="Maximum" value={formatNumberUnit(tracker.maximum, tracker.unit)} /></dl><ChartTable caption={`${tracker.habitName} numeric history`} headers={['Date', 'Value']} rows={tracker.points.map((point) => [formatDate(point.date), formatNumberUnit(point.value, tracker.unit)])} /></article>; }
function ChartTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: string[][] }) { return <details className="mt-5 rounded-xl border border-[var(--border)] p-3 text-sm"><summary className="cursor-pointer font-medium">View {caption.toLowerCase()}</summary><div className="mt-3 max-h-72 overflow-y-auto"><table className="w-full table-fixed text-left"><caption className="sr-only">{caption}</caption><thead className="text-xs text-[var(--muted-foreground)]"><tr>{headers.map((header) => <th key={header} className="px-1 py-2 font-medium">{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={`${row[0]}-${index}`} className="border-t border-[var(--border)]">{row.map((cell, cellIndex) => <td key={cellIndex} className="break-words px-1 py-2">{cell}</td>)}</tr>)}</tbody></table></div></details>; }
function TaskMetric({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl bg-[var(--card)] p-3"><dt className="text-xs text-[var(--muted-foreground)]">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd></div>; }

function scopeValue(scope: StatisticsScope) { return scope.kind === 'all' ? 'all' : `${scope.kind}:${scope.id}`; }
function scopeLabel(scope: StatisticsScope) { return scope.kind === 'all' ? 'all visible habits' : scope.kind === 'habit' ? 'one habit' : 'one category'; }
function formatDate(date: string) { return format(parseISO(date), 'MMM d'); }
function formatEntryDate(date: string) { return format(parseISO(date), 'MMM d, yyyy'); }
function formatEntryTimestamp(timestamp: string | null | undefined, timeZone: string) { return timestamp ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(timestamp)) : 'Not completed'; }
function formatEntryValue(habit: StatisticsHabit, entry: HabitCompletion) {
  if (habit.type === 'tracker' && habit.tracker_mode !== 'number') return entry.tracker_response === null || entry.tracker_response === undefined ? '—' : entry.tracker_response ? habit.tracker_positive_label || 'Yes' : habit.tracker_negative_label || 'No';
  if (habit.type === 'input') return entry.input_text || (entry.input_image_url ? 'Image saved' : '—');
  if (habit.type === 'time') return entry.completed_time?.slice(0, 5) ?? '—';
  if (entry.value !== null) return formatNumberUnit(entry.value, habit.target_unit ?? (habit.type === 'timed' ? 'seconds' : null));
  return habit.type === 'yes_no' ? entry.completed ? 'Completed' : 'Not completed' : '—';
}
function formatCountDelta(delta: number) { return `${delta >= 0 ? '+' : ''}${delta}`; }
function formatDelta(delta: number | null) { return delta === null ? '—' : `${delta >= 0 ? '+' : ''}${delta} pp`; }
function formatClock(minutes: number) { const hours = Math.floor(minutes / 60); return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`; }
function polar(cx: number, cy: number, radius: number, degrees: number): [number, number] { const radians = (degrees * Math.PI) / 180; return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)]; }
function formatHourLabel(hour: number) { const period = hour < 12 ? 'am' : 'pm'; const base = hour % 12 || 12; return `${base}${period}`; }
function formatNumberUnit(value: number, unit: string | null) { return `${value}${unit ? ` ${unit}` : ''}`; }
function targetComparisonText(target: StatisticsAnalyticsModel['habits'][number]['targetComparison']) { if (!target) return 'No numeric or clock target'; if (target.average === null) return 'No recorded target values'; if (target.kind === 'clock') return `Average ${formatClock(Math.round(target.average))}; target ${formatClock(target.target)}; ${target.successRate}% on or before target`; return `Average ${target.average} ${target.unit}; target ${target.target} ${target.unit}; ${target.successRate}% at target`; }
function trendSummary(model: StatisticsAnalyticsModel) { return `${model.totalCompleted} of ${model.totalScheduled} scheduled habits completed.`; }
function weekdaySummary(model: StatisticsAnalyticsModel) { const strongest = model.weekday.filter((day) => day.completionRate !== null).sort((a, b) => (b.completionRate ?? 0) - (a.completionRate ?? 0))[0]; return strongest ? `Weekday completion pattern. Strongest day is ${weekdayNames[strongest.weekday]} at ${strongest.completionRate}%.` : 'No habits were scheduled in this range.'; }
