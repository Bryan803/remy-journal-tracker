import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimedHabit } from '@/components/habits/TimedHabit';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({
  recordCompletion: vi.fn(),
}));

const mockedRecordCompletion = vi.mocked(recordCompletion);
const dateKey = '2026-08-05';
const storageKey = `ramy_timer_habit-1_${dateKey}`;

const habit: Habit = {
  id: 'habit-1',
  user_id: 'user-1',
  category_id: null,
  name: 'Focused work',
  description: null,
  type: 'timed',
  target_value: 60,
  target_unit: null,
  schedule_type: 'daily',
  schedule_config: {},
  is_active: true,
  carry_over: false,
  created_at: '2026-08-05T00:00:00Z',
  updated_at: '2026-08-05T00:00:00Z',
};

const completion: HabitCompletion = {
  id: 'completion-1',
  habit_id: habit.id,
  completed_date: dateKey,
  completed: false,
  value: 5,
  input_text: null,
  input_image_url: null,
  completed_late: false,
  created_at: '2026-08-05T00:00:00Z',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

describe('TimedHabit', () => {
  beforeEach(() => {
    localStorage.clear();
    mockedRecordCompletion.mockReset();
  });

  it('asks a new day to wait only while it runs', () => {
    const { container } = render(<TimedHabit habit={habit} completion={null} dateKey={dateKey} />);
    const waits = () => container.querySelector('[data-unsaved]') !== null;
    expect(waits()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(waits()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pause timer' }));
    expect(waits()).toBe(false);
  });

  it('keeps elapsed time recoverable until the stop save succeeds', async () => {
    const save = deferred<Awaited<ReturnType<typeof recordCompletion>>>();
    mockedRecordCompletion.mockReturnValueOnce(save.promise);

    render(
      <TimedHabit
        habit={habit}
        completion={completion}
        dateKey={dateKey}
      />
    );

    await screen.findByText('0:05');
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save timer' }));

    expect(JSON.parse(localStorage.getItem(storageKey) ?? '{}')).toMatchObject({
      elapsed: 5,
      state: 'paused',
    });

    await act(async () => {
      save.resolve({ data: completion, error: null });
      await save.promise;
    });

    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(await screen.findByRole('button', { name: 'Start timer' })).toBeEnabled();
  });
});
