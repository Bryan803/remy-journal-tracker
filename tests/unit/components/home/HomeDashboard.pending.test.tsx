import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import { recordCompletion } from '@/lib/habits/completions';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { DayDetailData } from '@/lib/day-detail';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ onDateSelect, initialRangeData }: { onDateSelect: (date: string, range: CalendarRangeData) => void; initialRangeData: CalendarRangeData }) => <><button onClick={() => onDateSelect('2026-08-02', initialRangeData)}>Select yesterday</button><button onClick={() => onDateSelect('2026-08-03', initialRangeData)}>Select today</button></> }));
vi.mock('@/components/day-tasks', () => ({ DayTaskList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/components/day/DayBreakControls', () => ({ DayBreakControls: () => <div /> }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));
const DAY = '2026-08-03';
const habit: Habit = { id: 'a', user_id: 'u', category_id: null, name: 'Alpha', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
const completion: HabitCompletion = { id: 'saved', habit_id: 'a', completed_date: DAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' };
const range: CalendarRangeData = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'UTC', failureThreshold: 65, habits: [habit], completions: [], signalsByDate: {} };
function deferred() {
  let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
  const promise = new Promise<Awaited<ReturnType<typeof recordCompletion>>>(res => { resolve = res; });
  return { promise, resolve };
}
const home = () => render(<HomeDashboard userId="u" habits={[habit]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey={DAY} todayKey={DAY} timeZone="UTC" />);
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

describe('Home shared pending completions', () => {
  it('updates hero, both header chips, group counts and both responsive rows before saving', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise); home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]);
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    expect(screen.getAllByText('1/1')).toHaveLength(2); expect(screen.getAllByText('1 of 1 today')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Mark as incomplete' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as incomplete' })[1]);
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument(); expect(recordCompletion).toHaveBeenCalledTimes(1);
    vi.mocked(recordCompletion).mockResolvedValueOnce({ data: { ...completion, completed: false }, error: null });
    await act(async () => request.resolve({ data: completion, error: null }));
    expect(recordCompletion).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('button', { name: 'Mark as complete' })).toHaveLength(2);
  });

  it('saves a habit tick without re-rendering Home in the action response', () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise); home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]);
    expect(recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'a', dateKey: DAY, completed: true, deferViewRefresh: true }));
  });

  it('retains the queue through selected-date list unmount and a stale range response', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise); home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Select yesterday' })[0]);
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument();
    await act(async () => request.resolve({ data: completion, error: null }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Select today' })[0]);
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Mark as incomplete' })).toHaveLength(2);
  });

  it('rolls hero and both header chips back when saving fails', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise); home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]);
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    await act(async () => request.resolve({ data: null, error: new Error('save failed') }));
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument();
    expect(screen.getAllByText('0/1')).toHaveLength(2); expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
  });
});

it('Day progress follows the pending completion and rollback', async () => {
  const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise);
  const detail = { userId: 'u', dateKey: DAY, todayKey: DAY, timeZone: 'UTC', habits: [habit], completions: [], assignedTasks: [], carryoverTasks: [], reminders: [], overdueReminders: [], journalEntry: null, journalLocked: false, breakDays: [], progress: {} } as unknown as DayDetailData;
  render(<DayDetailWorkspace detail={detail} userId="u" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
  expect(screen.getByText('1 / 1')).toBeInTheDocument(); expect(screen.getByText('100%')).toBeInTheDocument();
  await act(async () => request.resolve({ data: null, error: new Error('save failed') }));
  expect(screen.getByText('0 / 1')).toBeInTheDocument(); expect(screen.getByText('0%')).toBeInTheDocument();
});
