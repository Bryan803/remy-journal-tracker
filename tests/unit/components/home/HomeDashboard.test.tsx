import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';

vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ todayKey }: { todayKey: string }) => <div data-testid="calendar-today">{todayKey}</div> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: ({ dateKey }: { dateKey: string }) => <div data-testid="habit-date">{dateKey}</div> }));
vi.mock('@/components/day-tasks', () => ({ DayTaskList: ({ date }: { date: string }) => <div data-testid="task-date">{date}</div> }));

const range: CalendarRangeData = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'Asia/Jakarta', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} };

describe('HomeDashboard selected date', () => {
  it('uses the selected date for editable content while retaining the real today marker', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-12" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    expect(screen.getAllByText('Wednesday, 12 August 2026')).toHaveLength(2);
    expect(screen.getByTestId('habit-date')).toHaveTextContent('2026-08-12');
    expect(screen.getByTestId('task-date')).toHaveTextContent('2026-08-12');
    expect(screen.getByTestId('calendar-today')).toHaveTextContent('2026-08-18');
    expect(screen.getByRole('link', { name: 'Write for this day' })).toHaveAttribute('href', '/journal/2026-08-12/edit');
    expect(screen.queryByRole('link', { name: 'Open day' })).not.toBeInTheDocument();
  });

  it('clamps a long visit quote and exposes it on request', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" quote={{ excerpt: 'A long thought '.repeat(30), author: 'Author', source: 'Book' }} />);
    const toggle = screen.getByRole('button', { name: 'Show more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('— Author, Book')).toBeVisible();
  });

  it('shows the highest-ranked backlog tasks with a link to the full view', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" backlogTasks={[{ id: 'task-1', user_id: 'user', name: 'Book dentist', effort: 2, rank: 0, is_manually_ranked: false, created_at: '', updated_at: '' }]} />);
    expect(screen.getByText('Book dentist')).toBeVisible();
    expect(screen.getByRole('link', { name: /Open tasks/ })).toHaveAttribute('href', '/tasks');
  });
});
