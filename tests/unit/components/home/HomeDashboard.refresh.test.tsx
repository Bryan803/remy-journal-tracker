import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { ToastProvider } from '@/components/ui/Toast';
import { setDayTaskCompleted } from '@/actions/day-tasks';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { DayTask } from '@/types/database';

vi.mock('@/components/calendar', () => ({ HabitCalendar: () => <div /> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));

const TODAY = '2026-08-18';
const range: CalendarRangeData = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'Asia/Jakarta', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} };
const dayTask = (id: string, overrides: Partial<DayTask> = {}): DayTask => ({
  id, user_id: 'user', name: id, task_date: TODAY, type: 'yes_no', target_value: null, target_unit: null, current_value: null,
  completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '', ...overrides,
});

const renderHome = (dayTasks: DayTask[], dateKey = TODAY) => (
  <ToastProvider>
    <HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={dayTasks} dateKey={dateKey} todayKey={TODAY} timeZone="Asia/Jakarta" />
  </ToastProvider>
);

// Both layouts render in jsdom (media queries do not apply), so each day-task list appears twice.
const dayTaskLists = () => screen.getAllByRole('region', { name: 'Day tasks' });

describe('HomeDashboard day tasks after a server refresh', () => {
  it('shows a day task the refreshed props bring in (a list task ticked early from the Tasks card)', () => {
    const { rerender } = render(renderHome([dayTask('Walk the dog')]));
    expect(within(dayTaskLists()[0]).queryByText('Pay rent')).toBeNull();

    // The tick moved "Pay rent" from a later day onto today and completed it; revalidation sends new props.
    rerender(renderHome([dayTask('Walk the dog'), dayTask('Pay rent', { source_task_id: 'list-1', completed_at: '2026-08-18T03:00:00Z', submitted_at: '2026-08-18T03:00:00Z' })]));

    for (const list of dayTaskLists()) {
      expect(within(list).getByText('Pay rent')).toBeInTheDocument();
      expect(within(list).getByText('Walk the dog')).toBeInTheDocument();
    }
  });

  it('keeps a local edit that the refresh already reflects, and does not resync on an unrelated rerender', async () => {
    const walk = dayTask('Walk the dog');
    vi.mocked(setDayTaskCompleted).mockResolvedValue({ data: { ...walk, completed_at: '2026-08-18T02:00:00Z', submitted_at: '2026-08-18T02:00:00Z' }, error: null } as never);
    const props = [walk, dayTask('Water plants')];
    const { rerender } = render(renderHome(props));
    fireEvent.click(within(dayTaskLists()[0]).getByRole('button', { name: 'Mark Walk the dog complete' }));
    await waitFor(() => expect(within(dayTaskLists()[0]).getByRole('button', { name: 'Mark Walk the dog incomplete' })).toBeInTheDocument());

    // Same prop identity (a parent rerender, not a refresh): the local completion stays.
    rerender(renderHome(props));
    expect(within(dayTaskLists()[0]).getByRole('button', { name: 'Mark Walk the dog incomplete' })).toBeInTheDocument();
  });
});

describe('HomeDashboard day tasks across unrelated rerenders', () => {
  const carried = dayTask('Call mum', { task_date: '2026-08-15' });
  const rangeWith = (carryoverTasks: DayTask[]): CalendarRangeData => ({
    ...range,
    signalsByDate: { [TODAY]: { assignedTasks: [], carryoverTasks, carryoverCount: carryoverTasks.length, hasJournal: false, hasReminder: false } },
  });
  const renderWith = (dayTasks: DayTask[], calendarRange: CalendarRangeData) => (
    <ToastProvider>
      <HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={calendarRange} hasJournalEntry={false} reminders={[]} dayTasks={dayTasks} dateKey={TODAY} todayKey={TODAY} timeZone="Asia/Jakarta" />
    </ToastProvider>
  );
  const carryoverLists = () => screen.getAllByRole('region', { name: 'From earlier days' });

  it('keeps local day-task and carryover edits when props arrive with a new identity but the same content', async () => {
    const walk = dayTask('Walk the dog');
    vi.mocked(setDayTaskCompleted).mockImplementation(async (id: string) => {
      const task = id === walk.id ? walk : carried;
      return { data: { ...task, completed_at: '2026-08-18T02:00:00Z', submitted_at: '2026-08-18T02:00:00Z' }, error: null } as never;
    });
    const water = dayTask('Water plants');
    const { rerender } = render(renderWith([walk, water], rangeWith([carried])));
    fireEvent.click(within(dayTaskLists()[0]).getByRole('button', { name: 'Mark Walk the dog complete' }));
    fireEvent.click(within(carryoverLists()[0]).getByRole('button', { name: 'Mark Call mum complete' }));
    await waitFor(() => expect(within(dayTaskLists()[0]).getByRole('button', { name: 'Mark Walk the dog incomplete' })).toBeInTheDocument());
    await waitFor(() => expect(within(carryoverLists()[0]).getByRole('button', { name: 'Mark Call mum incomplete' })).toBeInTheDocument());

    // A habit tick or any parent rerender may hand over freshly built, equal props: local state stays.
    rerender(renderWith([{ ...walk }, { ...water }], structuredClone(rangeWith([carried]))));
    for (const list of dayTaskLists()) expect(within(list).getByRole('button', { name: 'Mark Walk the dog incomplete' })).toBeInTheDocument();
    for (const list of carryoverLists()) expect(within(list).getByRole('button', { name: 'Mark Call mum incomplete' })).toBeInTheDocument();
  });
});
