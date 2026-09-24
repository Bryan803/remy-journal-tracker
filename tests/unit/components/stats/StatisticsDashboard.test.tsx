import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatisticsDashboard } from '@/components/stats/StatisticsDashboard';
import type { HabitCompletion } from '@/types/database';
import type { StatisticsAnalyticsModel, StatisticsHabit } from '@/lib/stats';

const habit: StatisticsHabit = {
  id: 'habit-1', user_id: 'user-1', category_id: null, name: 'Walk', description: null,
  type: 'count', target_value: 10, target_unit: 'steps', schedule_type: 'daily', schedule_config: {},
  is_active: true, is_private: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', category: null,
};

const entry: HabitCompletion = {
  id: 'entry-1', habit_id: habit.id, completed_date: '2026-09-24', completed: true,
  value: 42, input_text: null, input_image_url: null, note: 'Steady pace',
  completed_at: '2026-09-24T15:30:00Z', created_at: '2026-09-24T15:30:00Z',
};

const model = {
  range: { preset: '30', startDateKey: '2026-08-26', endDateKey: '2026-09-24' },
  previousRange: { startDateKey: '2026-07-27', endDateKey: '2026-08-25' },
  scope: { kind: 'habit', id: habit.id }, daily: [], previousDaily: [], weekday: [], habits: [], categories: [],
  completionTimes: [], dayTasks: { assigned: 0, completed: 0, sameDayCompleted: 0, carriedOver: 0, completedLate: 0, openCarryover: 0, averageDaysLate: null, oldestOpenCarryoverDays: null },
  totalScheduled: 0, totalCompleted: 0, completionRate: null,
  comparison: { currentRate: 0, previousRate: 0, percentagePointDelta: null }, numericTrackers: [],
} as StatisticsAnalyticsModel;

describe('StatisticsDashboard habit entry log', () => {
  it('shows the complete saved entry details for a single-habit scope', () => {
    render(<StatisticsDashboard model={model} habits={[habit]} categories={[]} privacyLocked={false} habitEntryLog={{ habit, entries: [entry], timeZone: 'UTC' }} />);

    const log = screen.getByRole('heading', { name: 'Walk entry log' }).closest('section');
    expect(log).not.toBeNull();
    expect(within(log!).getByText('Sep 24, 2026')).toBeVisible();
    expect(within(log!).getByText(/Sep 24, 2026.*3:30 PM/)).toBeVisible();
    expect(within(log!).getByText('42 steps')).toBeVisible();
    expect(within(log!).getByText('Steady pace')).toBeVisible();
  });
});
