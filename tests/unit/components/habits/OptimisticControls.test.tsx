import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CountHabit } from '@/components/habits/CountHabit';
import { TrackerHabit } from '@/components/habits/TrackerHabit';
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
});
