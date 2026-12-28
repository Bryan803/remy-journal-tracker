import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitCalendar } from '@/components/calendar/HabitCalendar';
import { calculateDailyProgress } from '@/lib/daily-progress';
import { getCalendarTone } from '@/lib/calendar-tone';
import { addCalendarDays } from '@/lib/calendar-date';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { DayTask, Habit, HabitCompletion } from '@/types/database';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams('view=month&date=2026-08-19'),
}));
vi.mock('@/lib/calendar-client', () => ({ loadCalendarRange: vi.fn(() => new Promise(() => undefined)) }));
vi.mock('@/lib/daily-progress', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/daily-progress')>();
  return { ...actual, calculateDailyProgressFromIndex: vi.fn(actual.calculateDailyProgressFromIndex) };
});

const { calculateDailyProgressFromIndex } = await import('@/lib/daily-progress');

const timeZone = 'Asia/Bangkok';
const todayKey = '2026-08-19';
const habit = (overrides: Partial<Habit>): Habit => ({ id: 'h', user_id: 'u', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-03T20:00:00Z', updated_at: '', ...overrides });
const completion = (overrides: Partial<HabitCompletion>): HabitCompletion => ({ id: 'c', habit_id: 'daily', completed_date: '2026-08-05', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
const task = (overrides: Partial<DayTask>): DayTask => ({ id: 't', user_id: 'u', name: 'Task', task_date: '2026-08-06', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '', ...overrides });

const habits = [
  habit({ id: 'daily' }),
  habit({ id: 'mwf', schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } }),
  habit({ id: 'count', type: 'count', target_value: 3, schedule_type: 'every_x_days', schedule_config: { interval: 2, start_date: '2026-08-04' } }),
  habit({ id: 'weekly', schedule_type: 'times_per_week', schedule_config: { times: 3 } }),
];
const completions = [
  completion({ id: '1', completed_date: '2026-08-05' }),
  completion({ id: '2', habit_id: 'mwf', completed_date: '2026-08-05' }),
  completion({ id: '3', habit_id: 'count', completed_date: '2026-08-06', value: 2 }),
  completion({ id: '4', habit_id: 'count', completed_date: '2026-08-08', value: 3 }),
  completion({ id: '5', completed_date: '2026-08-10', completed_late: true }),
  completion({ id: '6', completed_date: '2026-08-12' }),
  completion({ id: '7', habit_id: 'weekly', completed_date: '2026-08-12' }),
];
const signalsByDate: CalendarRangeData['signalsByDate'] = {
  '2026-08-06': { assignedTasks: [task({ id: 'a', completed_at: '2026-08-06T03:00:00Z' }), task({ id: 'b' })], carryoverTasks: [], carryoverCount: 0, hasJournal: true, hasReminder: false },
  '2026-08-11': { assignedTasks: [task({ id: 'c', task_date: '2026-08-11', completed_at: '2026-08-13T03:00:00Z' })], carryoverTasks: [], carryoverCount: 1, hasJournal: false, hasReminder: true },
  '2026-08-21': { assignedTasks: [task({ id: 'd', task_date: '2026-08-21' })], carryoverTasks: [], carryoverCount: 0, hasJournal: false, hasReminder: false },
};
const range: CalendarRangeData = { startDateKey: '2026-07-27', endDateKey: '2026-09-06', timeZone, failureThreshold: 65, habits, completions, signalsByDate, breakDays: ['2026-08-14', '2026-08-25'] };
const completionUpdates = [completion({ id: '8', completed_date: '2026-08-12', completed: false }), completion({ id: '9', completed_date: '2026-08-13' })];

function expectedCell(dateKey: string) {
  const merged = [...completions.filter((item) => !completionUpdates.some((update) => update.habit_id === item.habit_id && update.completed_date === item.completed_date)), ...completionUpdates];
  const breakDays = new Set(range.breakDays);
  const progress = calculateDailyProgress({ dateKey, timeZone, habits, completions: merged, dayTasks: signalsByDate[dateKey]?.assignedTasks ?? [], breakDays });
  const tone = getCalendarTone(progress.completionPercentage, { isFuture: dateKey > todayKey, isToday: dateKey === todayKey, isBreak: breakDays.has(dateKey), failureThreshold: 65 });
  return { progress, tone };
}

describe('HabitCalendar month progress', () => {
  beforeEach(() => { vi.mocked(calculateDailyProgressFromIndex).mockClear(); });

  it('renders the same progress and tone per cell as the daily-progress calculator', () => {
    render(<HabitCalendar initialRangeData={range} todayKey={todayKey} completionUpdates={completionUpdates} />);
    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(42);
    let dateKey = range.startDateKey;
    const statuses = new Set<string>();
    for (const cell of cells) {
      const { progress, tone } = expectedCell(dateKey);
      statuses.add(tone.status);
      expect(cell, dateKey).toHaveClass(`calendar-tone--${tone.status}`);
      expect(cell.querySelector('.calendar-month__percent'), dateKey).toHaveTextContent(progress.completionPercentage === null ? '—' : `${progress.completionRate}%`);
      if (tone.status !== 'break') expect(cell.getAttribute('aria-label'), dateKey).toContain(progress.completionPercentage === null ? 'No applicable items' : `${progress.completionRate}% complete`);
      if (tone.tone === null) expect(cell.getAttribute('style'), dateKey).toBeNull();
      else expect(cell.style.background, dateKey).toContain(`${Math.round(tone.tone * 1000) / 10}%`);
      dateKey = addCalendarDays(dateKey, 1);
    }
    expect(statuses.size).toBeGreaterThanOrEqual(4);
  });

  it('computes each month cell once per render and not at all when an unrelated parent re-render passes equal props', () => {
    const { rerender } = render(<HabitCalendar initialRangeData={range} todayKey={todayKey} completionUpdates={completionUpdates} onDateSelect={() => undefined} />);
    const firstRender = vi.mocked(calculateDailyProgressFromIndex).mock.calls.length;
    expect(firstRender).toBeGreaterThan(0);
    expect(firstRender).toBeLessThanOrEqual(42 * 2);
    vi.mocked(calculateDailyProgressFromIndex).mockClear();
    rerender(<HabitCalendar initialRangeData={range} todayKey={todayKey} completionUpdates={completionUpdates} onDateSelect={() => undefined} />);
    expect(calculateDailyProgressFromIndex).not.toHaveBeenCalled();
  });
});


it.each([0, 2])('shows a break cell with %i done', (done) => {
  const date = '2026-08-14';
  const entries = ['daily', 'mwf'].slice(0, done).map((id) => completion({ id, habit_id: id, completed_date: date }));
  render(<HabitCalendar initialRangeData={{ ...range, completions: entries }} completionUpdates={[]} todayKey={todayKey} />);
  const cell = screen.getByRole('gridcell', { name: new RegExp(`.*14.*On break${done ? ', 2 done' : ''}`, 'i') });
  expect(cell).toHaveClass('calendar-tone--break');
  expect(cell.querySelector('.calendar-month__percent')).toHaveTextContent(done ? '2' : '—');
});
