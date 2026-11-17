import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';

vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/components/calendar', () => ({ HabitCalendar: () => <div /> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));

const range = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'UTC', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} } as never as CalendarRangeData;
const base = { userId: 'u', habits: [], initialCompletions: [], hasJournalEntry: false, dayTasks: [], dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'UTC', initialCalendarRange: range, reminders: [] };
const activeBreak = { id: 'b1', start_date: '2026-08-17', end_date: '2026-08-20', label: null };

describe('HomeDashboard take a break link', () => {
  it('links to the add-break form when no break is active', () => {
    render(<HomeDashboard {...base} />);
    const links = screen.getAllByRole('link', { name: 'Take a break' });
    expect(links.length).toBeGreaterThan(0);
    links.forEach((link) => expect(link).toHaveAttribute('href', '/settings/breaks?add=1'));
    expect(screen.queryByText('Manage breaks')).toBeNull();
  });

  it('is hidden while a break is active', () => {
    render(<ToastProvider><HomeDashboard {...base} activeBreak={activeBreak} /></ToastProvider>);
    expect(screen.queryByRole('link', { name: 'Take a break' })).toBeNull();
    expect(screen.getByText('Manage breaks')).toBeInTheDocument();
  });
});
