import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { ToastProvider } from '@/components/ui/Toast';
import { loadCalendarRange } from '@/lib/calendar-client';
import { recordCompletion } from '@/lib/habits/completions';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { DayTask, Habit, Note } from '@/types/database';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/calendar-client', () => ({ loadCalendarRange: vi.fn() }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/components/day-tasks', () => ({
  DayTaskList: ({ date, initialTasks, onTasksChange }: { date: string; initialTasks: DayTask[]; onTasksChange: (tasks: DayTask[]) => void }) => (
    <div data-testid="day-tasks" data-date={date}>
      {initialTasks.map((task) => <span key={task.id}>{task.name}</span>)}
      <button type="button" onClick={() => onTasksChange(initialTasks)}>Save task</button>
    </div>
  ),
}));

const DAY = '2026-12-24';
const TODAY = '2026-12-25';
const NEXT_DAY = '2026-12-26';
const habit = { id: 'walk', user_id: 'u', category_id: null, name: 'Walk', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-12-01T00:00:00Z', updated_at: '' } as Habit;
const task = (name: string, date: string) => ({ id: name, user_id: 'u', name, task_date: date, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }) as DayTask;
const december = (tasks: Record<string, DayTask[]> = {}, overrides: Partial<CalendarRangeData> = {}): CalendarRangeData => ({
  startDateKey: '2026-11-30', endDateKey: '2027-01-03', timeZone: 'UTC', failureThreshold: 65, habits: [habit], completions: [],
  signalsByDate: Object.fromEntries(Object.entries(tasks).map(([date, assignedTasks]) => [date, { assignedTasks, carryoverTasks: [], carryoverCount: 0, hasJournal: false, hasReminder: false }])),
  ...overrides,
});
const home = ({ dateKey = TODAY, todayKey = TODAY, range = december(), reminders = [], timeZone = 'UTC' }: { dateKey?: string; todayKey?: string; range?: CalendarRangeData; reminders?: Note[]; timeZone?: string } = {}) => (
  <ToastProvider>
    <HomeDashboard userId="u" habits={range.habits} initialCompletions={range.completions} initialCalendarRange={range} hasJournalEntry={false} reminders={reminders} dayTasks={range.signalsByDate[dateKey]?.assignedTasks ?? []} dateKey={dateKey} todayKey={todayKey} timeZone={timeZone} />
  </ToastProvider>
);
const calendars = () => screen.getAllByTestId('habit-calendar');
const pick = (name: RegExp, calendar = 0) => fireEvent.click(within(calendars()[calendar]).getByRole('gridcell', { name }));
/** Every place that shows or writes the selected day. */
const shownDays = () => new Set([
  ...calendars().map((calendar) => within(calendar).getByTestId('calendar-navigation-label').getAttribute('href')!.replace('/day/', '')),
  ...screen.getAllByTestId('day-tasks').map((list) => list.dataset.date!),
  screen.getByRole('link', { name: /Write|writing/ }).getAttribute('href')!.replace('/journal/', '').replace('/edit', ''),
]);

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  vi.mocked(loadCalendarRange).mockReset();
  vi.mocked(recordCompletion).mockReset();
});

describe('HomeDashboard with its calendars', () => {
  it('keeps both calendars on the picked day through a reload, with one read', async () => {
    let finish!: (range: CalendarRangeData) => void;
    vi.mocked(loadCalendarRange).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(home());
    pick(/^Thursday 24 December/);
    expect(shownDays()).toEqual(new Set([DAY]));

    fireEvent.click(screen.getAllByRole('button', { name: 'Save task' })[0]);
    expect(loadCalendarRange).toHaveBeenCalledTimes(1);
    await act(async () => finish(december({ [DAY]: [task('Fresh', DAY)] })));
    expect(shownDays()).toEqual(new Set([DAY]));
    expect(screen.getAllByText('Fresh')).toHaveLength(2);
    for (const calendar of calendars()) expect(within(calendar).getByRole('gridcell', { name: /^Thursday 24 December.*1 assigned task/ })).toBeInTheDocument();
  });

  it('shares the view and the loaded month', async () => {
    vi.mocked(loadCalendarRange).mockResolvedValue(december({}, { startDateKey: '2026-10-26', endDateKey: '2026-12-06' }));
    render(home());
    await act(async () => { fireEvent.click(within(calendars()[1]).getByRole('button', { name: 'Previous month' })); });
    expect(loadCalendarRange).toHaveBeenCalledTimes(1);
    expect(shownDays()).toEqual(new Set(['2026-11-25']));
    fireEvent.click(within(calendars()[0]).getByRole('button', { name: 'Week' }));
    for (const calendar of calendars()) expect(within(calendar).getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('HomeDashboard on a new day', () => {
  it('moves a page that follows today, and a tick then saves to the new day', async () => {
    vi.mocked(recordCompletion).mockReturnValue(new Promise(() => undefined));
    const { rerender } = render(home());
    rerender(home({ dateKey: NEXT_DAY, todayKey: NEXT_DAY, range: december({ [NEXT_DAY]: [task('New day', NEXT_DAY)] }) }));
    expect(shownDays()).toEqual(new Set([NEXT_DAY]));
    expect(screen.getAllByText('New day')).toHaveLength(2);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]); });
    expect(recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'walk', dateKey: NEXT_DAY }));
  });

  it('keeps a day the user picked', () => {
    const { rerender } = render(home());
    pick(/^Thursday 24 December/);
    rerender(home({ dateKey: DAY, todayKey: NEXT_DAY }));
    expect(shownDays()).toEqual(new Set([DAY]));
    expect(within(calendars()[0]).getByRole('gridcell', { current: 'date' })).toHaveAccessibleName(/^Saturday 26 December/);
  });

  it('does not jump back when props for an earlier pick arrive after a newer one', () => {
    const { rerender } = render(home());
    pick(/^Thursday 24 December/);
    pick(/^Wednesday 23 December/);
    rerender(home({ dateKey: DAY }));
    expect(shownDays()).toEqual(new Set(['2026-12-23']));
  });
});

describe('HomeDashboard with fresh server data', () => {
  it('updates both calendars and the selected day without another read', () => {
    const { rerender } = render(home({ range: december({ [NEXT_DAY]: [task('Pay rent', NEXT_DAY)] }) }));
    rerender(home({ range: december({ [TODAY]: [task('Pay rent', TODAY)] }) }));
    for (const calendar of calendars()) {
      expect(within(calendar).getByRole('gridcell', { name: /^Friday 25 December.*1 assigned task/ })).toBeInTheDocument();
      expect(within(calendar).getByRole('gridcell', { name: /^Saturday 26 December/ })).not.toHaveAccessibleName(/assigned task/);
    }
    expect(screen.getAllByText('Pay rent')).toHaveLength(2);
    pick(/^Saturday 26 December/);
    expect(screen.queryByText('Pay rent')).toBeNull();
    expect(loadCalendarRange).not.toHaveBeenCalled();
  });

  it('keeps a tick that is still saving when the picked day is refreshed', async () => {
    vi.mocked(recordCompletion).mockReturnValue(new Promise(() => undefined));
    const { rerender } = render(home());
    pick(/^Thursday 24 December/);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]); });
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    await act(async () => rerender(home({ dateKey: DAY })));
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
  });
});

describe('HomeDashboard reminders', () => {
  it('shows the time in the profile zone', () => {
    const reminder = { id: 'n1', title: 'Call', reminder_at: '2026-12-24T18:00:00Z' } as Note;
    render(home({ reminders: [reminder], timeZone: 'Asia/Jakarta' }));
    expect(screen.getAllByText('Today · 01:00')).toHaveLength(2);
  });
});
