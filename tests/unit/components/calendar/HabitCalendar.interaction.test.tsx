import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitCalendar } from '@/components/calendar/HabitCalendar';
import type { CalendarRangeData } from '@/lib/calendar-range';

const navigation = { push: vi.fn(), replace: vi.fn() };
let query = 'view=month&date=2026-08-19';

vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock('@/actions/calendar', () => ({ loadCalendarRange: vi.fn() }));
vi.mock('react-calendar', () => ({ default: () => <div data-testid="month-grid" /> }));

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
    navigation.push.mockReset();
    navigation.replace.mockReset();
  });

  it('writes view and date changes to the URL with keyboard-accessible controls', () => {
    render(<HabitCalendar initialRangeData={monthRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(screen.getByRole('button', { name: 'Previous month' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(navigation.push).toHaveBeenLastCalledWith('/?view=week&date=2026-08-19', { scroll: false });

    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(navigation.push).toHaveBeenLastCalledWith('/?view=month&date=2026-07-19', { scroll: false });
  });

  it('does not overwrite an early view change when the initial URL uses defaults', () => {
    query = '';
    render(<HabitCalendar initialRangeData={monthRange} todayKey="2026-08-19" completionUpdates={[]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));

    expect(navigation.replace).not.toHaveBeenCalled();
    expect(navigation.push).toHaveBeenCalledWith('/?date=2026-08-19&view=week', {
      scroll: false,
    });
  });

  it('restores a Week URL state after a rerender and exposes its date-detail links', () => {
    query = 'view=week&date=2026-08-19';
    render(<HabitCalendar initialRangeData={weekRange} todayKey="2026-08-19" completionUpdates={[]} />);

    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: /Mon 17 Aug/i })).toHaveAttribute('href', '/day/2026-08-17');
    expect(screen.getByRole('link', { name: /Sun 23 Aug/i })).toHaveAttribute('href', '/day/2026-08-23');
  });
});
