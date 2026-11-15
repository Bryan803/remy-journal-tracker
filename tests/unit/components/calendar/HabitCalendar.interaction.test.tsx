import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

describe('HabitCalendar break days', () => {
  const habit = { id: 'h1', user_id: 'u', category_id: null, name: 'Walk', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, created_at: '2026-08-01T00:00:00.000Z', updated_at: '' };
  const breakRange = { ...monthRange, habits: [habit], breakDays: ['2026-08-18', '2026-08-25'] } as unknown as CalendarRangeData;

  beforeEach(() => {
    query = 'view=month&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
  });

  it('a missed past break day and a future break day both read "On break", never low', () => {
    render(<HabitCalendar initialRangeData={breakRange} todayKey="2026-08-19" completionUpdates={[]} />);
    const past = screen.getByRole('gridcell', { name: /18 August\. On break/ });
    const future = screen.getByRole('gridcell', { name: /25 August\. On break/ });
    expect(past.className).toContain('calendar-tone--break');
    expect(future.className).toContain('calendar-tone--break');
    // A missed day without a break is still low.
    expect(screen.getByRole('gridcell', { name: /17 August\. Below 65% threshold/ })).toBeInTheDocument();
  });

  it('adds an "On break" legend entry', () => {
    render(<HabitCalendar initialRangeData={breakRange} todayKey="2026-08-19" completionUpdates={[]} />);
    expect(screen.getByText('On break')).toBeInTheDocument();
  });
});

describe('HabitCalendar day view weekly target', () => {
  const weekly = { id: 'w1', user_id: 'u', category_id: null, name: 'Gym', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 5 }, is_active: true, created_at: '2026-08-01T00:00:00.000Z', updated_at: '' };
  const base = { ...monthRange, habits: [weekly] };

  beforeEach(() => {
    query = 'view=day&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
    vi.mocked(loadCalendarRange).mockReset();
  });

  it('loads the whole Monday week and counts the week\'s other break days toward the target', async () => {
    const dayOnly = { ...base, startDateKey: '2026-08-19', endDateKey: '2026-08-19', breakDays: [] } as unknown as CalendarRangeData;
    const fullWeek = { ...base, startDateKey: '2026-08-17', endDateKey: '2026-08-23', breakDays: ['2026-08-17', '2026-08-18', '2026-08-20', '2026-08-21'] } as unknown as CalendarRangeData;
    vi.mocked(loadCalendarRange).mockResolvedValue(fullWeek);
    render(<HabitCalendar initialRangeData={dayOnly} todayKey="2026-08-19" completionUpdates={[]} />);

    await waitFor(() => expect(loadCalendarRange).toHaveBeenCalledWith('2026-08-17', '2026-08-23'));
    expect(await screen.findByText(/Weekly 0\/3/)).toBeInTheDocument();
  });
});
