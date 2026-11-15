import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import type { DayDetailData } from '@/lib/day-detail';

vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/breaks', () => ({ markBreakDay: vi.fn(), unmarkBreakDay: vi.fn() }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));

const task = (id: string, name: string, task_date: string) => ({ id, user_id: 'u', name, task_date, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, created_at: '', updated_at: '' });
const note = (id: string, title: string, reminder_at: string) => ({ id, title, reminder_at });

function detail(overrides: Partial<DayDetailData>): DayDetailData {
  return { userId: 'u', dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'Asia/Jakarta', habits: [], completions: [], assignedTasks: [], carryoverTasks: [], reminders: [], overdueReminders: [], journalEntry: null, journalLocked: false, progress: {} as never, ...overrides } as DayDetailData;
}

describe('DayDetailWorkspace lateness', () => {
  it('carryover task from 2 days ago shows Late 2d', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ carryoverTasks: [task('c1', 'Old chore', '2026-08-16')] as never })} />);
    expect(screen.getByText('Late 2d')).toBeInTheDocument();
    expect(screen.getByText('Old chore')).toBeInTheDocument();
  });

  it('task assigned today shows no badge', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ assignedTasks: [task('a1', 'Today chore', '2026-08-18')] as never })} />);
    expect(screen.queryByText(/^Late \d+d$/)).toBeNull();
  });

  it('overdue reminder 3 days old shows Late 3d (danger)', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ overdueReminders: [note('n1', 'Call bank', '2026-08-15T03:00:00Z')] as never })} />);
    const badge = screen.getByText('Late 3d').closest('[data-tone]');
    expect(badge).toHaveAttribute('data-tone', 'danger');
  });

  it('reminder earlier today shows no badge', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ overdueReminders: [note('n2', 'Water plants', '2026-08-18T00:30:00Z')] as never })} />);
    expect(screen.getByText('Water plants')).toBeInTheDocument();
    expect(screen.queryByText(/^Late \d+d$/)).toBeNull();
  });
});

describe('DayDetailWorkspace break day', () => {
  it('shows "On break" for the day and no Late badges', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ breakDays: ['2026-08-18'], carryoverTasks: [task('c1', 'Old chore', '2026-08-16')] as never, overdueReminders: [note('n1', 'Call bank', '2026-08-15T03:00:00Z')] as never })} />);
    expect(screen.getAllByText('On break').length).toBeGreaterThan(0);
    expect(screen.getByText('Old chore')).toBeInTheDocument();
    expect(screen.queryByText(/^Late \d+d$/)).toBeNull();
  });

  it('carryover lateness skips earlier break days', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ breakDays: ['2026-08-17'], carryoverTasks: [task('c1', 'Old chore', '2026-08-16')] as never })} />);
    expect(screen.getByText('Late 1d')).toBeInTheDocument();
  });
});
