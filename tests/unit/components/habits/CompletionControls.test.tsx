import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CountHabit } from '@/components/habits/CountHabit';
import { InputHabit } from '@/components/habits/InputHabit';
import { YesNoHabit } from '@/components/habits/YesNoHabit';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitType } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({
  recordCompletion: vi.fn(),
}));

const mockedRecordCompletion = vi.mocked(recordCompletion);

function makeHabit(type: HabitType): Habit {
  return {
    id: `habit-${type}`,
    user_id: 'user-1',
    category_id: null,
    name: `${type} habit`,
    description: null,
    type,
    target_value: type === 'count' ? 2 : null,
    target_unit: null,
    schedule_type: 'daily',
    schedule_config: {},
    is_active: true,
    carry_over: false,
    created_at: '2026-08-05T00:00:00Z',
    updated_at: '2026-08-05T00:00:00Z',
  };
}

describe('habit completion controls', () => {
  beforeEach(() => {
    mockedRecordCompletion.mockReset();
  });


  it('rolls a Yes/No optimistic update back when persistence fails', async () => {
    mockedRecordCompletion.mockResolvedValueOnce({
      data: null,
      error: new Error('save failed'),
    });

    render(
      <YesNoHabit
        habit={makeHabit('yes_no')}
        completion={null}
        dateKey="2026-08-05"
      />
    );

    fireEvent.click(screen.getByText('yes_no habit'));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Mark as complete' })
      ).toBeEnabled()
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save.');
  });

  it('rolls a Count optimistic update back when persistence fails', async () => {
    mockedRecordCompletion.mockResolvedValueOnce({
      data: null,
      error: new Error('save failed'),
    });

    render(
      <CountHabit
        habit={makeHabit('count')}
        completion={null}
        dateKey="2026-08-05"
      />
    );

    const card = screen.getByTestId('habit-count-habit-count');
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase count habit count' })
    );

    await waitFor(() =>
      expect(within(card).getByText('0 / 2')).toBeVisible()
    );
    expect(
      within(card).getByRole('textbox', { name: 'Add to or subtract from count habit count; press Enter' })
    ).toHaveValue('');
    expect(
      screen.getByRole('button', { name: 'Increase count habit count' })
    ).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save.');
  });

  it('keeps Input content open when persistence fails', async () => {
    mockedRecordCompletion.mockResolvedValueOnce({
      data: null,
      error: new Error('save failed'),
    });

    render(
      <InputHabit
        habit={makeHabit('input')}
        completion={null}
        dateKey="2026-08-05"
        userId="user-1"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add entry for input habit' }));
    const input = screen.getByPlaceholderText('Enter your response...');
    fireEvent.change(input, { target: { value: 'Keep this response' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByRole('alert');
    expect(screen.getByPlaceholderText('Enter your response...')).toBeVisible();
    expect(screen.getByPlaceholderText('Enter your response...')).toHaveValue('Keep this response');
  });

  it('transitions explicit properties on rows and the progress bar, never transition-all', () => {
    const { container } = render(
      <>
        <YesNoHabit habit={makeHabit('yes_no')} completion={null} dateKey="2026-08-05" flat />
        <CountHabit habit={makeHabit('count')} completion={null} dateKey="2026-08-05" flat />
        <InputHabit habit={makeHabit('input')} completion={null} dateKey="2026-08-05" userId="user-1" flat />
      </>
    );
    expect(container.querySelector('.transition-all')).toBeNull();
    expect(screen.getByTestId('habit-yesno-habit-yes_no')).toHaveClass('habit-row');
    expect(screen.getByTestId('habit-count-habit-count')).toHaveClass('habit-row');
    expect(screen.getByTestId('habit-input-habit-input')).toHaveClass('habit-row');
    expect(screen.getByTestId('habit-count-habit-count').querySelector('.habit-progress__fill')).not.toBeNull();
  });
});

