import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatisticsDashboard } from '@/components/stats/StatisticsDashboard';
import { buildStatisticsAnalyticsModel } from '@/lib/stats/analytics';
import type { HabitCompletion } from '@/types/database';
import type { StatisticsAnalyticsModel, StatisticsHabit } from '@/lib/stats';

const habit: StatisticsHabit = {
  id: 'habit-1', user_id: 'user-1', category_id: null, name: 'Walk', description: null,
  type: 'count', target_value: 10, target_unit: 'steps', schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, is_private: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', category: null,
};

const entry: HabitCompletion = {
  id: 'entry-1', habit_id: habit.id, completed_date: '2026-09-24', completed: true,
  value: 42, input_text: null, input_image_url: null, completed_late: false, note: 'Steady pace',
  completed_at: '2026-09-24T15:30:00Z', created_at: '2026-09-24T15:30:00Z',
};

const model = {
  range: { preset: '30', startDateKey: '2026-08-26', endDateKey: '2026-09-24' },
  previousRange: { startDateKey: '2026-07-27', endDateKey: '2026-08-25' },
  scope: { kind: 'habit', id: habit.id }, daily: [], rollingAverage: [], previousDaily: [], weekday: [], habits: [], topHabits: [], habitsNeedingAttention: [], categories: [],
  dayTasks: { assigned: 0, completed: 0, sameDayCompleted: 0, carriedOver: 0, completedLate: 0, openCarryover: 0, averageDaysLate: null, oldestOpenCarryoverDays: null },
  listTasks: { completed: 3, previousCompleted: 1 },
  totalScheduled: 0, totalCompleted: 0, completionRate: null,
  comparison: { currentRate: 0, previousRate: 0, percentagePointDelta: null }, numericTrackers: [],
} as StatisticsAnalyticsModel;

describe('StatisticsDashboard habit entry log', () => {
  it('shows the complete saved entry details for a single-habit scope', () => {
    render(<StatisticsDashboard model={model} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={{ habit, entries: [entry], timeZone: 'UTC' }} todayDateKey="2026-09-24" failureThreshold={65} />);

    const log = screen.getByRole('heading', { name: 'Walk entry log' }).closest('section');
    expect(log).not.toBeNull();
    expect(within(log!).getByText('Sep 24, 2026')).toBeVisible();
    expect(within(log!).getByText(/Sep 24, 2026.*3:30 PM/)).toBeVisible();
    expect(within(log!).getByText('42 steps')).toBeVisible();
    expect(within(log!).getByText('Steady pace')).toBeVisible();
  });

  it('puts the entry list in a focusable, labelled, height-capped scroll region', () => {
    render(<StatisticsDashboard model={model} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={{ habit, entries: [entry], timeZone: 'UTC' }} todayDateKey="2026-09-24" failureThreshold={65} />);

    const section = screen.getByRole('heading', { name: 'Walk entry log' }).closest('section')!;
    const region = within(section).getByRole('region', { name: 'Walk entries' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('max-h-[28rem]', 'overflow-y-auto', 'overscroll-contain');
    expect(within(region).getByRole('list')).toBeInTheDocument();
    expect(within(region).queryByRole('heading')).toBeNull();
  });

  it('has no scroll region when there are no entries', () => {
    render(<StatisticsDashboard model={model} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={{ habit, entries: [], timeZone: 'UTC' }} todayDateKey="2026-09-24" failureThreshold={65} />);

    const section = screen.getByRole('heading', { name: 'Walk entry log' }).closest('section')!;
    expect(within(section).queryByRole('region')).toBeNull();
    expect(within(section).getByText('No entries yet.')).toBeVisible();
  });

  it('shows linked habit results, streaks, callouts, rolling averages, and matching calendar tones', () => {
    const otherHabit = { ...habit, id: 'habit-2', name: 'Read' };
    const result = buildStatisticsAnalyticsModel({
      habits: [habit, otherHabit], completions: [{ ...entry, completed_date: '2026-08-01', completed_at: '2026-08-01T15:30:00Z' }], dayTasks: [],
      range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
    });
    render(<StatisticsDashboard model={result} habits={[habit, otherHabit]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-08-08" failureThreshold={65} />);

    expect(within(screen.getByRole('heading', { name: 'Per-habit results' }).closest('section')!).getAllByRole('link', { name: 'Walk' })[0]).toHaveAttribute('href', '/stats?scope=habit:habit-1');
    expect(screen.getByRole('heading', { name: 'Streak overview' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Best and needs attention' })).toBeVisible();
    expect(screen.getByText(/Rolling 7-day average/)).toBeVisible();
    expect(within(screen.getByRole('list', { name: /Completion calendar/ })).getByRole('listitem', { name: /Aug 1: 1 of 2 habits completed/ })).toHaveClass('calendar-tone--low');
    expect(screen.queryByText('When habits get done')).not.toBeInTheDocument();
  });

  it('shows weekly habit results when no habit is scheduled by day', () => {
    const weekly: StatisticsHabit = { ...habit, name: 'Gym', type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 1 } };
    const result = buildStatisticsAnalyticsModel({
      habits: [weekly], completions: [{ ...entry, value: null, completed_date: '2026-08-04' }], dayTasks: [],
      range: { preset: '7', startDateKey: '2026-08-03', endDateKey: '2026-08-09' }, scope: { kind: 'all' }, timeZone: 'UTC', todayKey: '2026-08-09',
    });
    expect(result.totalScheduled).toBe(0);
    render(<StatisticsDashboard model={result} habits={[weekly]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-08-09" failureThreshold={65} />);

    expect(screen.queryByText('No scheduled habits in this view')).toBeNull();
    expect(within(screen.getByRole('heading', { name: 'Per-habit results' }).closest('section')!).getAllByText('100%').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('heading', { name: 'Streak overview' }).closest('section')!).getByText('1 current · 1 longest weeks')).toBeVisible();
    // The charts are per day, so they have nothing to show.
    expect(screen.queryByRole('heading', { name: 'Daily habit completion' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Completion calendar' })).toBeNull();
  });

  it('shows break days as "On break" in the completion calendar, with a legend entry', () => {
    const result = buildStatisticsAnalyticsModel({
      habits: [habit], completions: [], dayTasks: [],
      range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
      breakDays: new Set(['2026-08-02']),
    });
    render(<StatisticsDashboard model={result} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-08-08" failureThreshold={65} />);
    const cell = within(screen.getByRole('list', { name: /Completion calendar/ })).getByRole('listitem', { name: /Aug 2: On break/ });
    expect(cell).toHaveClass('calendar-tone--break');
    expect(within(screen.getByLabelText('Completion calendar legend')).getByText(/on break/)).toBeInTheDocument();
    // A missed day without a break is still low.
    expect(within(screen.getByRole('list', { name: /Completion calendar/ })).getByRole('listitem', { name: /Aug 1: 0 of 1/ })).toHaveClass('calendar-tone--low');
  });
});

describe('StatisticsDashboard list tasks', () => {
  it('shows tasks completed with the prior-period comparison', () => {
    render(<StatisticsDashboard model={model} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-09-24" failureThreshold={65} />);
    expect(screen.getByText(/Tasks completed:/)).toHaveTextContent('Tasks completed: 3');
    expect(screen.getByText(/\+2/)).toBeVisible();
  });

  it('says tasks completed is unavailable when the read failed, not 0', () => {
    render(<StatisticsDashboard model={{ ...model, listTasks: null }} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-09-24" failureThreshold={65} />);
    expect(screen.getByText(/Tasks completed:/)).toHaveTextContent(/^Tasks completed: unavailable$/);
    expect(screen.queryByText(/from the prior period/)).toBeNull();
  });
});


it.each([0, 2])('shows %i done on break heatmap and trend', (done) => {
  const result = buildStatisticsAnalyticsModel({
    habits: [habit, { ...habit, id: 'habit-2' }], dayTasks: [],
    completions: done ? [entry, { ...entry, id: 'entry-2', habit_id: 'habit-2' }] : [],
    range: { preset: '7', startDateKey: '2026-09-23', endDateKey: '2026-09-24' },
    scope: { kind: 'all' }, timeZone: 'UTC', breakDays: new Set(['2026-09-24']),
  });
  render(<StatisticsDashboard model={result} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={null} todayDateKey="2026-09-24" failureThreshold={65} />);
  const cell = screen.getByRole('listitem', { name: `Sep 24: On break${done ? ', 2 done' : ''}` });
  expect(cell).toHaveClass('calendar-tone--break');
  expect(cell).toHaveTextContent(done ? '2' : '—');
  expect(screen.getAllByTitle(`Sep 24: On break${done ? ', 2 done' : ''}`)).toHaveLength(2);
  expect(screen.getAllByTitle(`Sep 24: On break${done ? ', 2 done' : ''}`)[0].querySelector('.calendar-tone--break')).toBeEmptyDOMElement();
});
