import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitCalendar } from '@/components/calendar/HabitCalendar';
import { loadCalendarRange } from '@/actions/calendar';
import type { CalendarRangeData } from '@/lib/calendar-range';

let query = 'view=month&date=2026-08-19';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock('@/actions/calendar', () => ({ loadCalendarRange: vi.fn() }));

const monthRange: CalendarRangeData = {
  startDateKey: '2026-07-27', endDateKey: '2026-09-06', timeZone: 'UTC', failureThreshold: 65,
  habits: [], completions: [], signalsByDate: {},
};
const weekRange: CalendarRangeData = {
  ...monthRange, startDateKey: '2026-08-17', endDateKey: '2026-08-23',
};

describe('HabitCalendar URL interactions', () => {
  beforeEach(() => {
    query = 'view=month&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
    vi.mocked(loadCalendarRange).mockReset();
    vi.mocked(loadCalendarRange).mockResolvedValue(monthRange);
  });

  it('prefetches an adjacent range only after navigation intent', () => {
    render(<HabitCalendar initialRangeData={monthRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(loadCalendarRange).not.toHaveBeenCalled();
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Previous month' }));

    expect(loadCalendarRange).toHaveBeenCalledTimes(1);
    expect(loadCalendarRange).toHaveBeenCalledWith('2026-06-29', '2026-08-02');
  });

  it('writes view and date changes to the URL with keyboard-accessible controls', () => {
    render(<HabitCalendar initialRangeData={monthRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(screen.getByRole('button', { name: 'Previous month' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(window.location.search).toBe('?view=week&date=2026-08-19');

    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(window.location.search).toBe('?view=week&date=2026-08-12');
  });

  it('does not overwrite an early view change when the initial URL uses defaults', () => {
    query = '';
    window.history.replaceState(null, '', '/');
    render(<HabitCalendar initialRangeData={monthRange} todayKey="2026-08-19" completionUpdates={[]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));

    expect(window.location.search).toBe('?date=2026-08-19&view=week');
  });

  it('restores a Week URL state after a rerender and exposes its date-detail links', () => {
    query = 'view=week&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
    render(<HabitCalendar initialRangeData={weekRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: /Mon 17 Aug/i })).toHaveAttribute('href', '/day/2026-08-17');
    expect(screen.getByRole('link', { name: /Sun 23 Aug/i })).toHaveAttribute('href', '/day/2026-08-23');
  });

  it('shows the selected date as the focused-day link between the arrows', () => {
    query = 'view=day&date=2026-08-17';
    window.history.replaceState(null, '', `/?${query}`);
    const dayRange: CalendarRangeData = {
      ...monthRange,
      startDateKey: '2026-08-17',
      endDateKey: '2026-08-17',
      signalsByDate: {
        '2026-08-17': { assignedTasks: [], carryoverCount: 0, hasJournal: false, hasReminder: false },
      },
    };
    render(<HabitCalendar initialRangeData={dayRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(screen.getByTestId('calendar-navigation-label')).toHaveTextContent('Mon 17 Aug');
    expect(screen.getByTestId('calendar-navigation-label')).toHaveAttribute('href', '/day/2026-08-17');
    expect(screen.queryByRole('button', { name: 'Go to today' })).not.toBeInTheDocument();
  });
});
