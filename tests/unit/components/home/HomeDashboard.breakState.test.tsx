import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import { createBreak, markBreakDay, restoreBreakDay } from '@/actions/breaks';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { Habit, HabitCompletion } from '@/types/database';

const calendar = vi.hoisted(() => ({ refreshKey: -1 }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn(), markBreakDay: vi.fn(), unmarkBreakDay: vi.fn(), restoreBreakDay: vi.fn(), createBreak: vi.fn(), updateBreak: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ refreshKey }: { refreshKey: number }) => { calendar.refreshKey = refreshKey; return <div />; } }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/components/habits/YesNoHabit', () => ({ YesNoHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));

const TODAY = '2026-08-18';
const SENTENCE = 'On break. Nothing is due, but anything you do still counts.';
const habit = (overrides: Partial<Habit> = {}): Habit => ({ id: 'run', user_id: 'u', category_id: null, name: 'Run', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const done = (habitId: string): HabitCompletion => ({ id: habitId, habit_id: habitId, completed_date: TODAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });
const range = (overrides: Partial<CalendarRangeData> = {}): CalendarRangeData => ({ startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'UTC', failureThreshold: 65, habits: [habit()], completions: [], signalsByDate: {}, breakDays: [], breaks: [], ...overrides });
const home = (props: Partial<Parameters<typeof HomeDashboard>[0]> = {}) => render(<ToastProvider><HomeDashboard userId="u" habits={[]} initialCompletions={[]} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" initialCalendarRange={range()} lateHistory={[]} {...props} /></ToastProvider>);

beforeEach(() => { vi.clearAllMocks(); window.localStorage.clear(); });

describe('Home local state after break changes', () => {
  it('marking today shows the On break card once, drops late badges and refreshes the month; Undo puts it back', async () => {
    const added = { id: 'b', start_date: TODAY, end_date: TODAY, label: null };
    vi.mocked(markBreakDay).mockResolvedValue({ data: { changed: true, summary: 'Break added', snapshot: { day: TODAY, before: [], after: [added] } }, error: null });
    vi.mocked(restoreBreakDay).mockResolvedValue({ data: { restored: true }, error: null });
    home();
    expect(screen.queryAllByText(/^Late /).length).toBeGreaterThan(0);
    expect(screen.queryByText(SENTENCE)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Take a break' })[0]);
    expect(await screen.findByRole('heading', { name: 'On break today' })).toBeInTheDocument();
    expect(screen.queryByText(/^Late /)).toBeNull();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(screen.queryByText('0 of 1 habits complete')).toBeNull();
    expect(calendar.refreshKey).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'On break today' })).toBeNull());
    expect(screen.queryAllByText(/^Late /).length).toBeGreaterThan(0);
    expect(screen.getByText('0 of 1 habits complete')).toBeInTheDocument();
    expect(calendar.refreshKey).toBe(2);
  });

  it('saving a range that runs past the loaded month updates the card and the button', async () => {
    const saved = { id: 'long', start_date: TODAY, end_date: '2026-09-10', label: 'Trip', user_id: 'u', created_at: '', updated_at: '' };
    vi.mocked(createBreak).mockResolvedValue({ data: saved, error: null });
    home();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pick dates' })[0]);
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: saved.end_date } });
    fireEvent.click(screen.getByRole('button', { name: 'Save break' }));
    expect(await screen.findByRole('heading', { name: /On break until .*10 September/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove break' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit dates' })[0]);
    expect(screen.getByLabelText('End date')).toHaveValue(saved.end_date);
    expect(screen.getByLabelText('Start date')).toHaveValue(TODAY);
  });

  it('says the break sentence once per layout on a past break day when today is not on break', () => {
    home({ dateKey: '2026-08-10', initialCalendarRange: range({ breakDays: ['2026-08-10'] }) });
    expect(screen.getAllByText(SENTENCE)).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Manage breaks' })).toBeNull();
  });

  it.each([['a normal', ['2026-08-18']], ['a break', ['2026-08-10', '2026-08-18']]] as const)('says it once while today is on break and %s past day is viewed', (_, breakDays) => {
    home({ dateKey: '2026-08-10', initialCalendarRange: range({ breakDays: [...breakDays] }), activeBreak: { id: 'b', start_date: TODAY, end_date: TODAY, label: null } });
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
  });

  it('header count and group count agree with a done off-day habit and an undone planned one', () => {
    const offDay = (id: string, name: string) => habit({ id, name, schedule_type: 'specific_days', schedule_config: { days: [1] } });
    home({ initialCompletions: [done('done')], initialCalendarRange: range({ habits: [offDay('done', 'Swim'), offDay('planned', 'Read')], plannedHabitIdsByDate: { [TODAY]: ['planned'] } }) });
    expect(screen.getByText('1 of 1 habits complete')).toBeInTheDocument();
    expect(screen.getAllByText('1 of 1 today')).toHaveLength(2);
    expect(screen.getAllByText('Planned')).toHaveLength(2);
  });
});
