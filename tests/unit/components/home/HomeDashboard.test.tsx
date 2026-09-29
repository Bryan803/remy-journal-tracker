import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';

vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ todayKey }: { todayKey: string }) => <div data-testid="calendar-today">{todayKey}</div> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: ({ dateKey }: { dateKey: string }) => <div data-testid="habit-date">{dateKey}</div> }));
vi.mock('@/components/day-tasks', () => ({ DayTaskList: ({ date }: { date: string }) => <div data-testid="task-date">{date}</div> }));

const range: CalendarRangeData = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'Asia/Jakarta', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} };

describe('HomeDashboard', () => {
  it('uses the selected date for editable content while retaining the real today marker', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-12" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    // The mobile and xl layouts both render in jsdom (media queries do not apply), so content appears twice.
    expect(screen.getAllByTestId('habit-date')[0]).toHaveTextContent('2026-08-12');
    expect(screen.getAllByTestId('task-date')[0]).toHaveTextContent('2026-08-12');
    expect(screen.getAllByTestId('calendar-today')[0]).toHaveTextContent('2026-08-18');
    expect(screen.getByRole('link', { name: 'Write for this day' })).toHaveAttribute('href', '/journal/2026-08-12/edit');
  });

  it('renders the welcome line as the hero title when there is no quote, with no caption', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    const hero = document.getElementById('home-hero-title')!;
    expect(hero.textContent).not.toContain('“');
    expect(screen.queryByText(/^— /)).toBeNull();
  });

  it('shows the quote as the hero title with its caption', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" quote={{ excerpt: 'A calm mind is its own reward.', author: 'Author', source: 'Book' }} />);
    const hero = document.getElementById('home-hero-title')!;
    expect(hero.textContent).toContain('A calm mind is its own reward.');
    expect(screen.getByText('— Author, Book')).toBeVisible();
  });

  it('clamps a long quote hero and exposes it on request', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" quote={{ excerpt: 'A long thought '.repeat(30), author: 'Author', source: 'Book' }} />);
    const toggle = screen.getByRole('button', { name: 'Show more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById('home-hero-title')!.className).toContain('line-clamp-4');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('home-hero-title')!.className).not.toContain('line-clamp-4');
  });

  it('shows the highest-ranked backlog tasks with a link to the full view', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" backlogTasks={[{ id: 'task-1', user_id: 'user', name: 'Book dentist', effort: 2, rank: 0, is_manually_ranked: false, created_at: '', updated_at: '' }]} />);
    expect(screen.getAllByText('Book dentist')[0]).toBeVisible();
    expect(screen.getAllByRole('link', { name: /Open tasks/ })[0]).toHaveAttribute('href', '/tasks');
  });

  it('does not render the removed "A page for later" journal card', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    expect(screen.queryByText('A page for later')).toBeNull();
  });

  it('collapses the one-day card to a single line when every task is complete', () => {
    const completedTask = { id: 't1', user_id: 'user', name: 'Done task', task_date: '2026-08-18', type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: '2026-08-18T00:00:00Z', completed_at: '2026-08-18T00:00:00Z', created_at: '', updated_at: '' };
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[completedTask]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    const showButton = screen.getAllByRole('button', { name: /All 1 done · Show/ })[0];
    expect(showButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(showButton);
    // Expanding renders the DayTaskList for that day.
    expect(screen.getAllByTestId('task-date').length).toBeGreaterThan(0);
  });
});
