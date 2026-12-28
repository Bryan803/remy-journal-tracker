import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';
import { markBreakDay } from '@/actions/breaks';

vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn(), markBreakDay: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: () => <div /> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));

const range = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'UTC', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} } as never as CalendarRangeData;
const base = { userId: 'u', habits: [], initialCompletions: [], hasJournalEntry: false, dayTasks: [], dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'UTC', initialCalendarRange: range, reminders: [] };
const activeBreak = { id: 'b1', start_date: '2026-08-17', end_date: '2026-08-20', label: null };

describe('HomeDashboard take a break link', () => {
  it('marks a viewed past day while today is on break and shares both layouts and one dialog', async () => {
    const day = '2026-08-10';
    const added = { id: 'past', start_date: day, end_date: day, label: null };
    vi.mocked(markBreakDay).mockResolvedValue({ data: { changed: true, summary: 'Break added', snapshot: { day, before: [], after: [added] } }, error: null });
    render(<ToastProvider><HomeDashboard {...base} dateKey={day} activeBreak={activeBreak} /></ToastProvider>);
    fireEvent.click(screen.getAllByRole('button', { name: 'Take a break' })[0]);
    await waitFor(() => expect(markBreakDay).toHaveBeenCalledWith(day));
    expect(await screen.findAllByRole('button', { name: 'Remove break' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit dates' })[1]);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByLabelText('Start date')).toHaveValue(day);
  });
  it('offers break buttons when no break is active', () => {
    render(<HomeDashboard {...base} />);
    expect(screen.getAllByRole('button', { name: 'Take a break' })).toHaveLength(2);
    expect(screen.queryByText('Manage breaks')).toBeNull();
  });

  it('offers viewed-day controls while today has an active break', () => {
    render(<ToastProvider><HomeDashboard {...base} activeBreak={activeBreak} /></ToastProvider>);
    expect(screen.getAllByRole('button', { name: 'Take a break' })).toHaveLength(2);
    expect(screen.getByText('Manage breaks')).toBeInTheDocument();
  });
});
