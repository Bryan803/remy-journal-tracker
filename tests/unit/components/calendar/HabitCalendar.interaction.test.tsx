import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitCalendar } from '@/components/calendar/HabitCalendar';
import { loadCalendarRange } from '@/lib/calendar-client';
import type { Habit, HabitCompletion } from '@/types/database';
import type { CalendarRangeData } from '@/lib/calendar-range';

let query = 'view=month&date=2026-08-19';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock('@/lib/calendar-client', () => ({ loadCalendarRange: vi.fn() }));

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

  it.each(['week', 'day'])('shows break done counts in %s summaries', (view) => {
    query = `view=${view}&date=2026-08-19`;
    window.history.replaceState(null, '', `/?${query}`);
    const data = { ...monthRange, breakDays: ['2026-08-19'],
      habits: [{ id: 'h', name: 'Read', type: 'yes_no', schedule_type: 'daily', schedule_config: {}, is_active: true, created_at: '2026-01-01T00:00:00Z' } as Habit],
      completions: [{ id: 'c', habit_id: 'h', completed_date: '2026-08-19', completed: true } as HabitCompletion] };
    const { container } = render(<HabitCalendar initialRangeData={data} todayKey="2026-08-19" completionUpdates={[]} />);
    expect(screen.getByText('On break, 1 done')).toBeVisible();
    expect(container.querySelector('.calendar-summary.calendar-tone--break')).not.toHaveTextContent('100%');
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

describe('HabitCalendar done late', () => {
  const habit = { id: 'mon', user_id: 'u', category_id: null, name: 'Monday run', description: null, type: 'yes_no' as const, target_value: null, target_unit: null, schedule_type: 'specific_days' as const, schedule_config: { days: [1] }, is_active: true, carry_over: true, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
  const entry = (overrides: Record<string, unknown> = {}) => ({ id: 'c1', habit_id: 'mon', completed_date: '2026-08-17', completed: true, value: null, input_text: null, input_image_url: null, completed_late: true, created_at: '', ...overrides });
  const range = (completions: ReturnType<typeof entry>[]): CalendarRangeData => ({ ...monthRange, habits: [habit], completions });

  beforeEach(() => {
    query = 'view=month&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
    vi.mocked(loadCalendarRange).mockReset();
    vi.mocked(loadCalendarRange).mockResolvedValue(monthRange);
  });

  it('marks a done-late day with a hollow done mark and the label "Done late"', () => {
    render(<HabitCalendar initialRangeData={range([entry()])} todayKey="2026-08-19" completionUpdates={[]} />);
    const day = screen.getByRole('gridcell', { name: /^Monday 17 August\./ });
    expect(day).toHaveAccessibleName(expect.stringContaining('Done late'));
    expect(day).toHaveClass('calendar-month__day--late');
    expect(day.querySelector('.calendar-late-mark')).toHaveAttribute('title', 'Done late');
    expect(screen.getByRole('gridcell', { name: /^Monday 10 August\./ })).not.toHaveAccessibleName(expect.stringContaining('Done late'));
    expect(screen.getByText('Done late')).toBeInTheDocument();
  });

  it('does not mark an on-time or unticked entry', () => {
    render(<HabitCalendar initialRangeData={range([entry({ completed_late: false }), entry({ id: 'c2', completed_date: '2026-08-10', completed: false })])} todayKey="2026-08-19" completionUpdates={[]} />);
    expect(screen.queryByText('Done late')).toBeNull();
    expect(document.querySelector('.calendar-late-mark')).toBeNull();
  });

  it('follows live completion updates and shows the state in the week view', () => {
    query = 'view=week&date=2026-08-19';
    window.history.replaceState(null, '', `/?${query}`);
    const week = { ...range([]), startDateKey: '2026-08-17', endDateKey: '2026-08-23' };
    render(<HabitCalendar initialRangeData={week} todayKey="2026-08-19" completionUpdates={[entry()]} />);
    const monday = screen.getByText(/Mon 17 Aug/).closest('a') as HTMLElement;
    expect(monday).toHaveTextContent('Done late');
    expect(monday.querySelector('[title="Done late"]')).not.toBeNull();
  });
});
