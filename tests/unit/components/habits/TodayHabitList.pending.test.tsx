import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/lib/storage/journal', () => ({ createSignedJournalImageUrl: vi.fn(), uploadJournalImage: vi.fn() }));
const DAY = '2026-08-03';
const habit = (overrides: Partial<Habit> = {}): Habit => ({ id: 'a', user_id: 'user', category_id: null, name: 'Alpha', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const saved = (overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: 'saved', habit_id: 'a', completed_date: DAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
function deferred() {
  let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Awaited<ReturnType<typeof recordCompletion>>>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const group = () => screen.getByRole('button', { name: /Uncategorized/ });
const renderList = (habits = [habit()], completions: HabitCompletion[] = []) => render(<TodayHabitList habits={habits} completions={completions} dateKey={DAY} todayKey={DAY} timeZone="UTC" userId="user" />);
const finish = async (request: ReturnType<typeof deferred>, completion = saved()) => act(async () => request.resolve({ data: completion, error: null }));

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
afterEach(() => { localStorage.clear(); vi.useRealTimers(); });

describe('TodayHabitList pending completion saves', () => {
  it('resumes the full recovered timer after a failed stop and saves accumulated seconds', async () => {
    vi.useFakeTimers();
    localStorage.setItem(`ramy_timer_a_${DAY}`, JSON.stringify({ elapsed: 90, state: 'paused', lastTick: Date.now() }));
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValueOnce(request.promise).mockResolvedValueOnce({ data: saved({ value: 92 }), error: null });
    renderList([habit({ type: 'timed', target_value: 60 })]);
    await act(async () => vi.advanceTimersByTime(1));
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save timer' }));
    await act(async () => request.resolve({ data: null, error: new Error('save failed') }));
    await act(async () => vi.advanceTimersByTime(1));
    expect(screen.getByText('0 of 1 today')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume timer' }));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(screen.getByText('1:32')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save timer' }));
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'a', dateKey: DAY, completed: true, value: 92 });
    await act(async () => {});
  });

  it('shows target-reaching timer feedback during an unsaved active session', async () => {
    vi.useFakeTimers(); renderList([habit({ type: 'timed', target_value: 2 })]);
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(screen.getByTestId('habit-timed-a')).toHaveClass('bg-[var(--done-soft)]');
    expect(recordCompletion).not.toHaveBeenCalled();
  });
  it('updates the count immediately, freezes order, and retains a save resolved while collapsed', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise);
    renderList([habit(), habit({ id: 'b', name: 'Bravo' })]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as complete' })[0]);
    expect(screen.getByText('1 of 2 today')).toBeInTheDocument();
    expect([...document.querySelectorAll('[data-habit-row]')].map(row => row.getAttribute('data-habit-row'))).toEqual(['a', 'b']);
    fireEvent.click(group()); await finish(request); fireEvent.click(group());
    expect(screen.getByRole('button', { name: 'Mark as incomplete' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('1 of 2 today')).toBeInTheDocument();
    expect([...document.querySelectorAll('[data-habit-row]')].map(row => row.getAttribute('data-habit-row'))).toEqual(['b', 'a']);
  });

  it('restores the pending row when reopened before its save resolves', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise);
    renderList(); fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    fireEvent.click(group()); fireEvent.click(group());
    expect(screen.getByRole('button', { name: 'Mark as incomplete' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('1 of 1 today')).toBeInTheDocument();
    await finish(request);
    expect(screen.getByRole('button', { name: 'Mark as incomplete' })).not.toHaveAttribute('aria-busy');
  });

  it('rolls back a rejected action while collapsed and preserves Retry after reopen', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValueOnce(request.promise).mockResolvedValueOnce({ data: saved(), error: null });
    renderList(); fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' })); fireEvent.click(group());
    await act(async () => request.reject(new Error('network unavailable')));
    expect(screen.getByText('0 of 1 today')).toBeInTheDocument();
    fireEvent.click(group()); expect(screen.getByRole('alert')).toHaveTextContent('Could not save.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByText('1 of 1 today')).toBeInTheDocument();
    await act(async () => {});
    expect(recordCompletion).toHaveBeenCalledTimes(2); expect(screen.queryByRole('alert')).toBeNull();
  });

  it('coalesces three quick toggles to the final completed state', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise);
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as incomplete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    expect(recordCompletion).toHaveBeenCalledTimes(1); expect(screen.getByText('1 of 1 today')).toBeInTheDocument();
    await finish(request);
    expect(screen.getByRole('button', { name: 'Mark as incomplete' })).toHaveAttribute('aria-pressed', 'true');
    expect(recordCompletion).toHaveBeenCalledTimes(1);
  });

  it('retries the latest untick intent when an earlier tick fails', async () => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValueOnce(request.promise).mockResolvedValueOnce({ data: saved({ completed: false }), error: null });
    renderList(); fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' })); fireEvent.click(screen.getByRole('button', { name: 'Mark as incomplete' }));
    await act(async () => request.resolve({ data: null, error: new Error('save failed') }));
    fireEvent.click(group()); fireEvent.click(group()); fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'a', dateKey: DAY, completed: false });
    await act(async () => {}); expect(screen.getByText('0 of 1 today')).toBeInTheDocument();
  });

  it.each(['count', 'time', 'input', 'tracker', 'timed'] as const)('%s publishes completion before saving, then rolls back on failure', async type => {
    const request = deferred(); vi.mocked(recordCompletion).mockReturnValue(request.promise);
    if (type === 'timed') localStorage.setItem(`ramy_timer_a_${DAY}`, JSON.stringify({ elapsed: 60, state: 'paused', lastTick: Date.now() }));
    renderList([habit({ type, target_value: type === 'timed' ? 60 : 1, tracker_mode: 'choice' })]);
    if (type === 'count') fireEvent.click(screen.getByRole('button', { name: 'Increase Alpha count' }));
    if (type === 'time') { fireEvent.change(screen.getByLabelText('Completion time for Alpha'), { target: { value: '08:30' } }); fireEvent.click(screen.getByRole('button', { name: 'Save time' })); }
    if (type === 'input') { fireEvent.click(screen.getByRole('button', { name: 'Add entry for Alpha' })); fireEvent.change(screen.getByPlaceholderText('Enter your response...'), { target: { value: 'A daily note' } }); fireEvent.click(screen.getByRole('button', { name: 'Save' })); }
    if (type === 'tracker') fireEvent.click(screen.getByRole('button', { name: 'No' }));
    if (type === 'timed') fireEvent.click(await screen.findByRole('button', { name: 'Stop and save timer' }));
    expect(recordCompletion).toHaveBeenCalledTimes(1); expect(screen.getByText('1 of 1 today')).toBeInTheDocument();
    fireEvent.click(group()); await act(async () => request.resolve({ data: null, error: new Error('save failed') }));
    expect(screen.getByText('0 of 1 today')).toBeInTheDocument();
    fireEvent.click(group()); expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' })).toBeEnabled();
  });
});
