import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HabitTodayProgress } from '@/components/habits/HabitTodayProgress';
import type { Habit, HabitType } from '@/types/database';

vi.mock('@/components/habits/YesNoHabit', () => ({
  YesNoHabit: () => <div data-testid="yes_no-control" />,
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
          date={new Date('2026-07-29T12:00:00Z')}
          userId="user-1"
        />
      );

      expect(screen.getByTestId(`${type}-control`)).toBeInTheDocument();
    }
  );
});
