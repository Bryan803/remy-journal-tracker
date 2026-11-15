import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import type { DayDetailData } from '@/lib/day-detail';

const { refresh, markBreakDay, unmarkBreakDay } = vi.hoisted(() => ({ refresh: vi.fn(), markBreakDay: vi.fn(), unmarkBreakDay: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/actions/breaks', () => ({ markBreakDay, unmarkBreakDay }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));

function detail(overrides: Partial<DayDetailData>): DayDetailData {
  return { userId: 'u', dateKey: '2026-11-15', todayKey: '2026-11-16', timeZone: 'UTC', habits: [], completions: [], assignedTasks: [], carryoverTasks: [], reminders: [], overdueReminders: [], journalEntry: null, journalLocked: false, progress: {} as never, breakDays: [], breakRecord: null, ...overrides } as DayDetailData;
}
const onBreak = (overrides: Partial<DayDetailData> = {}) => detail({ breakDays: ['2026-11-15'], breakRecord: { id: 'b1', start: '2026-11-14', end: '2026-11-17', label: 'Trip' }, ...overrides });

beforeEach(() => { vi.clearAllMocks(); });

describe('DayDetailWorkspace break controls', () => {
  it('not on break: offers Mark as break day with the past-day hint', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({})} />);
    expect(screen.getByRole('button', { name: 'Mark as break day' })).toBeEnabled();
    expect(screen.getByText('Past days stop counting as misses.')).toBeInTheDocument();
  });

  it('today and future days show no past-day hint', () => {
    render(<DayDetailWorkspace userId="u" detail={detail({ dateKey: '2026-11-16' })} />);
    expect(screen.queryByText('Past days stop counting as misses.')).toBeNull();
  });

  it('on break: shows label and range, Remove this day and an Edit break link', () => {
    render(<DayDetailWorkspace userId="u" detail={onBreak()} />);
    expect(screen.getByText('Trip · Nov 14 – Nov 17')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove this day' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit break' })).toHaveAttribute('href', '/settings/breaks');
    expect(screen.queryByRole('button', { name: 'Mark as break day' })).toBeNull();
  });

  it('on break without a label shows just the range', () => {
    render(<DayDetailWorkspace userId="u" detail={onBreak({ breakRecord: { id: 'b1', start: '2026-11-15', end: '2026-11-15', label: null } })} />);
    expect(screen.getByText('Nov 15')).toBeInTheDocument();
  });

  it('marking calls the action and announces the summary politely, leaving the refresh to revalidatePath', async () => {
    markBreakDay.mockResolvedValue({ data: { changed: true, summary: 'Break now Nov 15' }, error: null });
    render(<DayDetailWorkspace userId="u" detail={detail({})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as break day' }));
    expect(markBreakDay).toHaveBeenCalledWith('2026-11-15');
    const status = screen.getByRole('status');
    await waitFor(() => expect(status).toHaveTextContent('Break now Nov 15'));
    expect(refresh).not.toHaveBeenCalled();
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Break now Nov 15');
  });

  it('removing calls unmarkBreakDay', async () => {
    unmarkBreakDay.mockResolvedValue({ data: { changed: true, summary: 'Break now Nov 14 and Nov 16 – Nov 17' }, error: null });
    render(<DayDetailWorkspace userId="u" detail={onBreak()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove this day' }));
    expect(unmarkBreakDay).toHaveBeenCalledWith('2026-11-15');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Break now Nov 14 and Nov 16 – Nov 17'));
    expect(refresh).not.toHaveBeenCalled();
  });

  it('disables the button while the action is pending', async () => {
    let resolve!: (value: unknown) => void;
    markBreakDay.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<DayDetailWorkspace userId="u" detail={detail({})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as break day' }));
    expect(screen.getByRole('button', { name: /Mark as break day|Saving/ })).toBeDisabled();
    resolve({ data: { changed: true, summary: 'Break now Nov 15' }, error: null });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mark as break day' })).toBeEnabled());
  });

  it('shows an inline alert and does not refresh when the action fails', async () => {
    markBreakDay.mockResolvedValue({ data: null, error: new Error('Only part of the change was saved.') });
    render(<DayDetailWorkspace userId="u" detail={detail({})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as break day' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only part of the change was saved.');
    expect(refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mark as break day' })).toBeEnabled());
  });

  it('keeps focus on the primary control after the hero swaps states', async () => {
    markBreakDay.mockResolvedValue({ data: { changed: true, summary: 'Break now Nov 15' }, error: null });
    const { rerender } = render(<DayDetailWorkspace userId="u" detail={detail({})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as break day' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Break now Nov 15'));
    rerender(<DayDetailWorkspace userId="u" detail={onBreak()} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove this day' })).toHaveFocus());
  });
});
