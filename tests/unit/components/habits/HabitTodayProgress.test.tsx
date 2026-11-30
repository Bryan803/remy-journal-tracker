import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HabitTodayProgress } from '@/components/habits/HabitTodayProgress';
import type { Habit, HabitType, HabitCompletion } from '@/types/database';
import { updateHabitCompletionNote } from '@/lib/habits/completions';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

vi.mock('@/lib/habits/completions', () => ({ updateHabitCompletionNote: vi.fn() }));

// Cards own their in-card note now, so the yes/no stub renders the real HabitEntryNote to keep the
// note-save wiring under test here. The other stubs stay bare (covered elsewhere).
vi.mock('@/components/habits/YesNoHabit', () => ({
  YesNoHabit: ({ habit, completion, dateKey, onUpdate }: { habit: Habit; completion: HabitCompletion | null; dateKey: string; onUpdate?: (c: HabitCompletion) => void }) => (
    <div data-testid="yes_no-control"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div>
  ),
}));
vi.mock('@/components/habits/CountHabit', () => ({
  CountHabit: () => <div data-testid="count-control" />,
}));
vi.mock('@/components/habits/TimedHabit', () => ({
  TimedHabit: () => <div data-testid="timed-control" />,
}));
vi.mock('@/components/habits/TimeHabit', () => ({
  TimeHabit: () => <div data-testid="time-control" />,
}));
vi.mock('@/components/habits/InputHabit', () => ({
  InputHabit: () => <div data-testid="input-control" />,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const makeHabit = (type: HabitType): Habit => ({
  id: 'habit-1',
  user_id: 'user-1',
  category_id: null,
  name: 'Test habit',
  description: null,
  type,
  target_value: type === 'yes_no' || type === 'input' ? null : 1,
  target_unit: null,
  schedule_type: 'daily',
  schedule_config: {},
  is_active: true,
  carry_over: false,
  created_at: '2026-07-29T00:00:00Z',
  updated_at: '2026-07-29T00:00:00Z',
});

describe('HabitTodayProgress', () => {
  it.each(['yes_no', 'count', 'timed', 'time', 'input'] as HabitType[])(
    'renders the %s control',
    (type) => {
      render(
        <HabitTodayProgress
          habit={makeHabit(type)}
          completion={null}
          dateKey="2026-07-29"
          userId="user-1"
        />
      );

      expect(screen.getByTestId(`${type}-control`)).toBeInTheDocument();
    }
  );

  it('saves an optional note for the selected habit entry', async () => {
    vi.mocked(updateHabitCompletionNote).mockResolvedValue({ data: { id: 'completion', habit_id: 'habit-1', completed_date: '2026-07-29', completed: false, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', note: 'Felt easy' }, error: null });
    render(<HabitTodayProgress habit={makeHabit('yes_no')} completion={null} dateKey="2026-07-29" userId="user-1" />);
    fireEvent.click(screen.getByRole('button', { name: /✎ Note/ }));
    fireEvent.change(screen.getByLabelText('Note for Test habit'), { target: { value: 'Felt easy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(updateHabitCompletionNote).toHaveBeenCalledWith('habit-1', '2026-07-29', 'Felt easy'));
  });
});
