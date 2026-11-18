import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';

vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: () => <div /> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));

const task = (id: string, name: string, task_date: string) => ({ id, user_id: 'u', name, task_date, type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' });
const note = (id: string, title: string, reminder_at: string) => ({ id, title, reminder_at }) as never;

function range(carryover: ReturnType<typeof task>[]): CalendarRangeData {
  return { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'Asia/Jakarta', failureThreshold: 65, habits: [], completions: [], signalsByDate: { '2026-08-18': { carryoverTasks: carryover } } } as never;
}
const base = { userId: 'u', habits: [], initialCompletions: [], hasJournalEntry: false, dayTasks: [], dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'Asia/Jakarta' };

describe('HomeDashboard lateness', () => {
  it('carryover task from 2 days ago shows Late 2d', () => {
    render(<HomeDashboard {...base} initialCalendarRange={range([task('c1', 'Old chore', '2026-08-16')])} reminders={[]} />);
    expect(screen.getAllByText('Late 2d').length).toBeGreaterThan(0);
  });

  it('task assigned today shows no badge', () => {
    render(<HomeDashboard {...base} initialCalendarRange={range([])} dayTasks={[task('a1', 'Today chore', '2026-08-18')]} reminders={[]} />);
    expect(screen.queryByText(/^Late \d+d$/)).toBeNull();
  });

  it('overdue reminder 3 days old shows Late 3d (danger)', () => {
    render(<HomeDashboard {...base} initialCalendarRange={range([])} reminders={[note('n1', 'Call bank', '2026-08-15T03:00:00Z')]} />);
    expect(screen.getAllByText('Late 3d')[0].closest('[data-tone]')).toHaveAttribute('data-tone', 'danger');
  });

  it('reminder earlier today shows no badge', () => {
    render(<HomeDashboard {...base} initialCalendarRange={range([])} reminders={[note('n2', 'Water plants', '2026-08-18T00:30:00Z')]} />);
    expect(screen.getAllByText('Water plants').length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Late \d+d$/)).toBeNull();
  });
});
