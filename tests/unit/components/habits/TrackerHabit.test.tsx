import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TrackerHabit } from '@/components/habits/TrackerHabit';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));

const habit: Habit = { id: 'number', user_id: 'user', category_id: null, name: 'Temperature', description: null, type: 'tracker', tracker_mode: 'number', target_value: null, target_unit: '°C', schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '', updated_at: '' };

describe('number tracker', () => {
  it('accepts zero and signed decimals and saves the selected date', async () => {
    vi.mocked(recordCompletion).mockResolvedValue({ data: { id: 'completion', habit_id: 'number', completed_date: '2026-08-20', completed: true, value: -1.25 }, error: null } as never);
    render(<TrackerHabit habit={habit} completion={null} dateKey="2026-08-20" />);
    const input = screen.getByLabelText(/value/i);
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Save value' })).toBeEnabled();
    fireEvent.change(input, { target: { value: '-1.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }));
    await waitFor(() => expect(recordCompletion).toHaveBeenCalledWith({ habitId: 'number', dateKey: '2026-08-20', completed: true, trackerValue: -1.25 }));
  });
});
