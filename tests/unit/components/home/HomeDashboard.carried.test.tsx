import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import { recordCompletion } from '@/lib/habits/completions';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ onDateSelect, initialRangeData }: { onDateSelect: (date: string, range: CalendarRangeData) => void; initialRangeData: CalendarRangeData }) => <><button onClick={() => onDateSelect('2026-11-24', initialRangeData)}>Select yesterday</button><button onClick={() => onDateSelect('2026-11-26', initialRangeData)}>Select tomorrow</button><button onClick={() => onDateSelect('2026-11-25', initialRangeData)}>Select today</button></> }));
vi.mock('@/components/day-tasks', () => ({ DayTaskList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));

// Wednesday; the Monday habit missed 2026-11-23.
const TODAY = '2026-11-25';
const MISSED = '2026-11-23';
const mondays: Habit = { id: 'mon', user_id: 'u', category_id: null, name: 'Monday run', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1] }, is_active: true, carry_over: true, created_at: '2026-11-01T00:00:00Z', updated_at: '' };
const entry = (overrides: Partial<HabitCompletion>): HabitCompletion => ({ id: 'saved', habit_id: 'mon', completed_date: MISSED, completed: true, value: null, input_text: null, input_image_url: null, completed_late: true, created_at: '', ...overrides });
const range = (habits: Habit[]): CalendarRangeData => ({ startDateKey: '2026-10-27', endDateKey: '2026-12-07', timeZone: 'UTC', failureThreshold: 65, habits, completions: [], signalsByDate: {} });
const home = (props: { habits?: Habit[]; lateHistory?: HabitCompletion[] | undefined; breakDays?: string[] } = {}) => {
  const habits = props.habits ?? [mondays];
  const lateHistory = 'lateHistory' in props ? props.lateHistory : [];
  return render(<HomeDashboard userId="u" habits={habits} initialCompletions={[]} initialCalendarRange={range(habits)} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" lateHistory={lateHistory} breakDays={props.breakDays} />);
};
function deferred() {
  let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
  const promise = new Promise<Awaited<ReturnType<typeof recordCompletion>>>((res) => { resolve = res; });
  return { promise, resolve };
}
const carriedRows = () => Array.from(document.querySelectorAll(`[data-carried-from="${MISSED}"]`)) as HTMLElement[];

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

describe('Home carried rows', () => {
  it('shows one carried row today for a missed Monday, with Late and "from Mon", counted in every total', () => {
    // Earlier Mondays were missed too: the badge still counts from M, the day the row records.
    home();
    // Both responsive layouts render the habits card.
    expect(carriedRows()).toHaveLength(2);
    const row = carriedRows()[0];
    expect(row).toHaveTextContent('Monday run');
    expect(row).toHaveTextContent('Late 2d');
    expect(row).toHaveTextContent('from Mon');
    expect(within(row).queryByRole('img', { name: /streak/ })).toBeNull();
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument();
    expect(screen.getAllByText('0/1')).toHaveLength(2);
    expect(screen.getAllByText('0 of 1 today')).toHaveLength(2);
  });

  it('labels an older miss with a short date', () => {
    const fortnightly = { ...mondays, id: 'fort', name: 'Fortnightly', schedule_type: 'every_x_days' as const, schedule_config: { interval: 20, start_date: '2026-11-10' } };
    home({ habits: [fortnightly] });
    const row = document.querySelector('[data-carried-from="2026-11-10"]') as HTMLElement;
    expect(row).toHaveTextContent('from 10 Nov');
  });

  it('is not shown on past or future dates, on a break day, or without the lateness history', () => {
    home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Select yesterday' })[0]);
    expect(carriedRows()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Select tomorrow' })[0]);
    expect(carriedRows()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Select today' })[0]);
    expect(carriedRows()).toHaveLength(2);
  });

  it('is not shown when today is a break day or the history did not load', () => {
    const { unmount } = home({ breakDays: [TODAY] });
    expect(carriedRows()).toHaveLength(0);
    unmount();
    home({ lateHistory: undefined });
    expect(carriedRows()).toHaveLength(0);
  });

  it('a carry-over habit also due today gets only its row for today, never a carried row', () => {
    // Wednesday is scheduled too: Monday's miss is dropped, only the late today row shows.
    const monWed = { ...mondays, id: 'mw', name: 'Mon and Wed', schedule_config: { days: [1, 3] } };
    const every2 = { ...mondays, id: 'e2', name: 'Every other day', schedule_type: 'every_x_days' as const, schedule_config: { interval: 2, start_date: '2026-11-01' } };
    home({ habits: [monWed, every2], lateHistory: [entry({ habit_id: 'mw', completed_date: '2026-11-20', completed_late: false }), entry({ habit_id: 'e2', completed_date: '2026-11-21', completed_late: false })] });
    expect(document.querySelectorAll('[data-carried-from]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-habit-row="mw"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-habit-row="e2"]')).toHaveLength(2);
    expect(screen.getByText('0 of 2 habits complete')).toBeInTheDocument();
  });

  it('is not shown once M is done on time', () => {
    home({ lateHistory: [entry({ completed_late: false })] });
    expect(carriedRows()).toHaveLength(0);
  });

  it('ticks M through the late path, stays shown as done, and unticks through it too', async () => {
    const request = deferred();
    vi.mocked(recordCompletion).mockReturnValue(request.promise);
    home();
    fireEvent.click(within(carriedRows()[0]).getByRole('button', { name: 'Mark as complete' }));
    expect(recordCompletion).toHaveBeenCalledWith({ habitId: 'mon', dateKey: MISSED, completed: true, late: true, deferViewRefresh: true });
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    await act(async () => request.resolve({ data: entry({ completed_at: '2026-11-25T08:00:00Z' }), error: null }));
    expect(carriedRows()).toHaveLength(2);
    expect(carriedRows()[0]).toHaveTextContent('Done late');
    expect(carriedRows()[0]).not.toHaveTextContent('Late 2d');
    expect(screen.getAllByText('1 of 1 today')).toHaveLength(2);
    expect(screen.getAllByText('1/1')).toHaveLength(2);

    vi.mocked(recordCompletion).mockResolvedValueOnce({ data: entry({ completed: false, completed_late: false }), error: null });
    await act(async () => { fireEvent.click(within(carriedRows()[0]).getByRole('button', { name: 'Mark as incomplete' })); });
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'mon', dateKey: MISSED, completed: false, late: true, deferViewRefresh: true });
    expect(carriedRows()).toHaveLength(2);
    expect(carriedRows()[0]).toHaveTextContent('Late 2d');
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument();
  });
});

describe('TodayHabitList carried rows it is given', () => {
  afterEach(() => vi.restoreAllMocks());

  it('drops a carried row for a habit due today, so a carry-over habit never shows two rows', () => {
    // Monday 2026-11-30: Mon/Thu/Sat and every-3-days habits are both due today, so their earlier misses are dropped.
    const monday = '2026-11-30';
    const stretch = { ...mondays, id: 'stretch', name: 'Stretch', schedule_config: { days: [1, 4, 6] } };
    const read = { ...mondays, id: 'read', name: 'Read', schedule_type: 'every_x_days' as const, schedule_config: { interval: 3, start_date: '2026-11-03' } };
    render(<TodayHabitList habits={[stretch, read]} completions={[]} dateKey={monday} todayKey={monday} timeZone="UTC" userId="u" lateHistory={[]} carriedRows={[{ habitId: 'stretch', dateKey: '2026-11-28' }, { habitId: 'read', dateKey: '2026-11-27' }]} />);
    expect(document.querySelectorAll('[data-carried-from]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-habit-row="stretch"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-habit-row="read"]')).toHaveLength(1);
    expect(screen.getByText('0 of 2 today')).toBeInTheDocument();
  });

  it('drops a carried row that is not the habit\'s carry-over day, and keys a valid one by habit and M', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const daily = { ...mondays, id: 'daily', schedule_type: 'daily' as const, schedule_config: {} };
    render(<TodayHabitList habits={[daily, mondays]} completions={[]} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="u" lateHistory={[]} carriedRows={[{ habitId: 'daily', dateKey: MISSED }, { habitId: 'mon', dateKey: '2026-11-16' }, { habitId: 'mon', dateKey: MISSED }]} />);
    expect(document.querySelectorAll('[data-habit-row="daily"]')).toHaveLength(1);
    expect(carriedRows()).toHaveLength(1);
    expect(document.querySelectorAll('[data-carried-from]')).toHaveLength(1);
    expect(screen.getByText('0 of 2 today')).toBeInTheDocument();
    expect(error.mock.calls.flat().join(' ')).not.toMatch(/same key/);
  });
});
