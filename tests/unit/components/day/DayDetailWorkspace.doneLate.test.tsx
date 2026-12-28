import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import type { DayDetailData } from '@/lib/day-detail';
import type { HabitCompletion } from '@/types/database';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/breaks', () => ({ markBreakDay: vi.fn(), unmarkBreakDay: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));

const MONDAY = '2026-11-23';
const habit = { id: 'mon', user_id: 'u', category_id: null, categories: null, name: 'Monday run', description: null, type: 'yes_no' as const, target_value: null, target_unit: null, schedule_type: 'specific_days' as const, schedule_config: { days: [1] }, is_active: true, carry_over: true, created_at: '2026-11-01T00:00:00Z', updated_at: '' };
const lateEntry: HabitCompletion = { id: 'c1', habit_id: 'mon', completed_date: MONDAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: true, completed_at: '2026-11-25T07:30:00Z', created_at: '' };

function detail(overrides: Partial<DayDetailData> = {}): DayDetailData {
  return { userId: 'u', dateKey: MONDAY, todayKey: '2026-11-26', timeZone: 'UTC', habits: [habit], completions: [lateEntry], assignedTasks: [], carryoverTasks: [], reminders: [], overdueReminders: [], journalEntry: null, journalLocked: false, progress: {} as never, breakDays: [], breakRecord: null, ...overrides } as DayDetailData;
}

describe('DayDetailWorkspace done late', () => {
  it('the row for the missed day says "Done late" with the weekday it was ticked', () => {
    render(<DayDetailWorkspace userId="u" detail={detail()} />);
    const row = screen.getByText('Monday run').closest('[data-habit-row]') as HTMLElement;
    expect(row).toHaveTextContent('Done late · ticked Wed');
    expect(row).not.toHaveTextContent(/Late \d+d/);
  });

  it('an on-time entry has no done-late label', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ completions: [{ ...lateEntry, completed_late: false }] })} />);
    expect(screen.queryByText(/Done late/)).toBeNull();
  });
});

describe('DayDetailWorkspace streak chip', () => {
  const daily = { ...habit, id: 'run', name: 'Run', schedule_type: 'daily' as const, schedule_config: {}, carry_over: false, created_at: '2026-11-20T00:00:00Z' };
  const done = (date: string): HabitCompletion => ({ ...lateEntry, id: date, habit_id: 'run', completed_date: date, completed_late: false, completed_at: null });
  const history = ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24', '2026-11-25'].map(done);
  const rowOf = (name: string) => screen.getByText(name).closest('[data-habit-row]') as HTMLElement;

  it('shows the streak as of the viewed date from the loaded history', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey: '2026-11-26', todayKey: '2026-11-26', habits: [daily], completions: [], lateHistory: history })} />);
    // Today undone does not break it; the 23rd's miss ends it at two days.
    expect(within(rowOf('Run')).getByRole('img', { name: '2-day streak' })).toBeInTheDocument();
  });

  it('a past viewed date left undone breaks the streak', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey: '2026-11-23', todayKey: '2026-11-26', habits: [daily], completions: [], lateHistory: history })} />);
    expect(within(rowOf('Run')).queryByRole('img', { name: /streak/ })).toBeNull();
    expect(rowOf('Run')).not.toHaveTextContent(/Late \d+d/);
  });

  it('a past viewed date that was done counts up to it', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey: '2026-11-22', todayKey: '2026-11-26', habits: [daily], completions: [done('2026-11-22')], lateHistory: history })} />);
    expect(within(rowOf('Run')).getByRole('img', { name: '3-day streak' })).toBeInTheDocument();
  });

  it('never shows carried rows, which are Home only', () => {
    // Today (Thu 26th) is not a Monday and Monday the 23rd was missed: Home would carry it, the Day view does not.
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey: '2026-11-26', todayKey: '2026-11-26', habits: [habit], completions: [], lateHistory: [] })} />);
    expect(document.querySelector('[data-carried-from]')).toBeNull();
    expect(screen.queryByText('Monday run')).toBeNull();
  });
});


describe('Day view one-off rows', () => {
  const dateKey = '2026-11-24';
  it('passes the planned tag and uses the listed count for the heading', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey, completions: [], plannedHabitIds: ['mon'] })} />);
    expect(screen.getByText('Planned')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Applicable habits (1)' })).toBeInTheDocument();
    expect(screen.getByText('0 of 0 today')).toBeVisible();
  });
  it('keeps a done off-day row when refreshed props remove it after unticking', () => {
    const { rerender } = render(<DayDetailWorkspace userId="u" detail={detail({ dateKey, completions: [{ ...lateEntry, completed_date: dateKey, completed_late: false }] })} />);
    expect(screen.getByText('1 of 1 today')).toBeVisible();
    rerender(<DayDetailWorkspace userId="u" detail={detail({ dateKey, habits: [], completions: [{ ...lateEntry, completed_date: dateKey, completed: false }] })} />);
    expect(screen.getByText('Monday run')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Applicable habits (1)' })).toBeInTheDocument();
  });
  it('shows break wording and the done count', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey, breakDays: [dateKey], completions: [{ ...lateEntry, completed_date: dateKey, completed_late: false }] })} />);
    expect(screen.getByRole('heading', { name: 'Habits' })).toBeInTheDocument();
    expect(screen.getAllByText('On break · 1 done').length).toBeGreaterThan(0);
    expect(screen.getByText('On break. Nothing is due, but anything you do still counts.')).toBeVisible();
  });
});
