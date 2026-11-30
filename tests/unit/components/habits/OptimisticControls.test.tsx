import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CountHabit } from '@/components/habits/CountHabit';
import { TrackerHabit } from '@/components/habits/TrackerHabit';
import { YesNoHabit } from '@/components/habits/YesNoHabit';
import { HabitCompletionContext, useHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
const save = vi.mocked(recordCompletion);
const base: Habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Habit', description: null, type: 'count', target_value: 20, target_unit: 'times', schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
const saved = (value: number): HabitCompletion => ({ id: 'completion', habit_id: 'habit', completed_date: '2026-08-19', completed: false, value, input_text: null, input_image_url: null, completed_late: false, tracker_response: null, created_at: '' });

describe('non-blocking optimistic controls', () => {
  it('coalesces ten rapid count taps to the exact newest value', async () => {
    let release!: (value: { data: HabitCompletion; error: null }) => void;
    save.mockReset();
    save.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    save.mockResolvedValue({ data: saved(10), error: null });
    render(<CountHabit habit={base} completion={null} dateKey="2026-08-19" />);
    const button = screen.getByRole('button', { name: 'Increase Habit count' });
    for (let index = 0; index < 10; index += 1) fireEvent.click(button);
    expect(within(screen.getByTestId('habit-count-habit')).getByText('10 / 20 times')).toBeVisible();
    expect(button).toBeEnabled();
    release({ data: saved(1), error: null });
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 10 })));
  });

  it('settles rapid + + + - on the final count without a bounce or a remount when the server confirms', async () => {
    const releases: Array<() => void> = [];
    save.mockReset();
    save.mockImplementation(({ value }) => new Promise((resolve) => {
      releases.push(() => resolve({ data: { ...saved(value ?? 0), submitted_at: '2026-08-19T10:00:00Z' }, error: null }));
    }));
    render(<CountHabit habit={base} completion={saved(2)} dateKey="2026-08-19" />);
    const row = screen.getByTestId('habit-count-habit');
    const bar = row.querySelector<HTMLElement>('[style*="%"]')!;
    const plus = screen.getByRole('button', { name: 'Increase Habit count' });
    fireEvent.click(plus); fireEvent.click(plus); fireEvent.click(plus);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Habit count' }));
    expect(within(row).getByText('4 / 20 times')).toBeVisible();
    expect(bar.style.width).toBe('20%');
    await act(async () => { releases[0](); });
    expect(within(row).getByText('4 / 20 times')).toBeVisible();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 4 }));
    await act(async () => { releases[1](); });
    expect(screen.getByTestId('habit-count-habit')).toBe(row);
    expect(row.querySelector('[style*="%"]')).toBe(bar);
    expect(within(row).getByText('4 / 20 times')).toBeVisible();
    expect(bar.style.width).toBe('20%');
    expect(row).not.toHaveAttribute('aria-busy');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('accepts a typed count and saves it when the field is committed', async () => {
    save.mockReset();
    save.mockResolvedValue({ data: { ...saved(2500), completed: true }, error: null });
    render(<CountHabit habit={{ ...base, name: 'Water Intake', target_value: 2500, target_unit: 'mL' }} completion={null} dateKey="2026-08-19" />);

    const input = screen.getByRole('textbox', { name: 'Add to or subtract from Water Intake count; press Enter' });
    fireEvent.change(input, { target: { value: '2500' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(input).toHaveValue('');
    await waitFor(() => expect(save).toHaveBeenCalledWith({
      habitId: 'habit',
      dateKey: '2026-08-19',
      completed: true,
      value: 2500,
    }));
  });

  it('increments by the configured button step and clamps at zero', async () => {
    save.mockReset();
    save.mockImplementation(async ({ value }) => ({ data: saved(value ?? 0), error: null }));
    render(<CountHabit habit={{ ...base, increment_step: 3 }} completion={saved(4)} dateKey="2026-08-19" />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Habit count' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ value: 7 })));
    // Decrementing by the step from a low value clamps at the floor of 0.
    render(<CountHabit habit={{ ...base, increment_step: 3, id: 'low' }} completion={{ ...saved(1), habit_id: 'low' }} dateKey="2026-08-19" />);
    fireEvent.click(within(screen.getByTestId('habit-count-low')).getByRole('button', { name: 'Decrease Habit count' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 0 })));
  });

  it('treats the negative tracker response as an explicit logged answer', async () => {
    save.mockReset();
    save.mockResolvedValue({ data: { ...saved(0), completed: true, tracker_response: false }, error: null });
    render(<TrackerHabit habit={{ ...base, type: 'tracker', tracker_positive_label: 'Did it', tracker_negative_label: 'Skipped' }} completion={null} dateKey="2026-08-19" />);
    const negative = screen.getByRole('button', { name: 'Skipped' });
    fireEvent.click(negative);
    expect(negative).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ completed: true, trackerResponse: false })));
  });

  it('serializes rapid tracker changes and persists the newest answer', async () => {
    let release!: (value: { data: HabitCompletion; error: null }) => void;
    save.mockReset();
    save.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    save.mockResolvedValue({ data: { ...saved(0), completed: true, tracker_response: false }, error: null });
    render(<TrackerHabit habit={{ ...base, type: 'tracker', tracker_positive_label: 'Did it', tracker_negative_label: 'Skipped' }} completion={null} dateKey="2026-08-19" />);
    const positive = screen.getByRole('button', { name: 'Did it' });
    const negative = screen.getByRole('button', { name: 'Skipped' });
    fireEvent.click(positive);
    fireEvent.click(negative);
    expect(negative).toHaveAttribute('aria-pressed', 'true');
    expect(negative).toBeEnabled();
    release({ data: { ...saved(0), completed: true, tracker_response: true }, error: null });
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ trackerResponse: false })));
    expect(negative).toHaveAttribute('aria-pressed', 'true');
  });

  describe('server confirm on a shared list', () => {
    const yesNo: Habit = { ...base, type: 'yes_no', target_value: null, target_unit: null };
    const confirmed = (overrides: Partial<HabitCompletion>): HabitCompletion => ({ ...saved(0), value: null, completed: true, id: 'real', created_at: '2026-08-19T10:00:00Z', submitted_at: '2026-08-19T10:00:00Z', completed_at: '2026-08-19T10:00:00Z', note: null, completed_time: null, ...overrides });
    const renderList = () => {
      const listRenders = { count: 0 };
      function List() {
        const { store, completions } = useHabitCompletionStore([]);
        listRenders.count += 1;
        return <HabitCompletionContext.Provider value={store}><p data-testid="done">{completions.filter((row) => row.completed).length}</p><YesNoHabit habit={yesNo} completion={null} dateKey="2026-08-19" /></HabitCompletionContext.Provider>;
      }
      render(<List />);
      return listRenders;
    };
    const tick = (data: HabitCompletion | null) => {
      let release!: () => void;
      save.mockReset();
      save.mockImplementation(() => new Promise((resolve) => { release = () => resolve(data ? { data, error: null } : { data: null, error: new Error('offline') }); }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
      return () => release();
    };

    it('clears the saving flag without re-rendering the list when the confirm matches what is shown', async () => {
      const listRenders = renderList();
      const release = tick(confirmed({}));
      const button = screen.getByRole('button', { name: 'Mark as incomplete' });
      expect(button).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByText('Saving')).toBeInTheDocument();
      const before = listRenders.count;
      await act(async () => { release(); });
      expect(button).not.toHaveAttribute('aria-busy');
      expect(screen.queryByText('Saving')).not.toBeInTheDocument();
      expect(listRenders.count).toBe(before);
    });

    it('re-renders the list when the confirm changes what is shown', async () => {
      const listRenders = renderList();
      const release = tick(confirmed({ completed: false }));
      expect(screen.getByTestId('done')).toHaveTextContent('1');
      const before = listRenders.count;
      await act(async () => { release(); });
      expect(listRenders.count).toBeGreaterThan(before);
      expect(screen.getByTestId('done')).toHaveTextContent('0');
      expect(screen.getByRole('button', { name: 'Mark as complete' })).not.toHaveAttribute('aria-busy');
    });

    it('rolls the list back and shows the error when the save fails', async () => {
      renderList();
      const release = tick(null);
      expect(screen.getByTestId('done')).toHaveTextContent('1');
      await act(async () => { release(); });
      expect(screen.getByTestId('done')).toHaveTextContent('0');
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save.');
      expect(screen.getByRole('button', { name: 'Mark as complete' })).not.toHaveAttribute('aria-busy');
    });
  });
});
