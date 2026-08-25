import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/components/habits/YesNoHabit', () => ({ YesNoHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/TrackerHabit', () => ({ TrackerHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/CountHabit', () => ({ CountHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/TimedHabit', () => ({ TimedHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/TimeHabit', () => ({ TimeHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/InputHabit', () => ({ InputHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));

const habit = (overrides: Partial<Habit>): Habit => ({ id: overrides.id ?? 'habit', user_id: 'user', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const completion = (overrides: Partial<HabitCompletion>): HabitCompletion => ({ id: 'completion', habit_id: 'habit', completed_date: '2026-08-03', completed: false, value: null, input_text: null, input_image_url: null, created_at: '', ...overrides });

describe('TodayHabitList shared completion semantics', () => {
  it('counts only target-reaching Count/Timed habits as completed for the selected date key', () => {
    const habits = [habit({ id: 'count-incomplete', name: 'Count incomplete', type: 'count', target_value: 3 }), habit({ id: 'timed-complete', name: 'Timed complete', type: 'timed', target_value: 60 })];
    const completions = [completion({ habit_id: 'count-incomplete', completed: true, value: 1 }), completion({ id: 'timed', habit_id: 'timed-complete', completed: false, value: 60 })];
    render(<TodayHabitList habits={habits} completions={completions} dateKey="2026-08-03" timeZone="Asia/Bangkok" userId="user" />);
    expect(screen.getByText('1/2 today')).toBeInTheDocument();
  });

  it('does not carry completions into another selected date', async () => {
    const dailyHabit = habit({ id: 'daily', name: 'Daily habit' });
    const done = completion({ habit_id: 'daily', completed: true, completed_date: '2026-08-03' });
    const { rerender } = render(<TodayHabitList key="2026-08-03" habits={[dailyHabit]} completions={[done]} dateKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    expect(screen.getByText('1/1 today')).toBeInTheDocument();
    rerender(<TodayHabitList key="2026-08-04" habits={[dailyHabit]} completions={[]} dateKey="2026-08-04" timeZone="Asia/Jakarta" userId="user" />);
    expect(await screen.findByText('0/1 today')).toBeInTheDocument();
  });

  it('starts category groups collapsed and lets them open independently', () => {
    const habits = [
      habit({ id: 'health', name: 'Walk', category_id: 'health', categories: { id: 'health', user_id: 'user', name: 'Health', color: '#4f8a68', created_at: '' } } as Partial<Habit>),
      habit({ id: 'focus', name: 'Read', category_id: 'focus', categories: { id: 'focus', user_id: 'user', name: 'Focus', color: '#8a6c4f', created_at: '' } } as Partial<Habit>),
    ];
    render(<TodayHabitList habits={habits} completions={[]} dateKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    const health = screen.getByText('Health').closest('details');
    const focus = screen.getByText('Focus').closest('details');
    expect(health).not.toHaveAttribute('open');
    expect(focus).not.toHaveAttribute('open');
    fireEvent.click(screen.getByText('Health'));
    expect(health).toHaveAttribute('open');
    expect(focus).not.toHaveAttribute('open');
  });

  it('renders future habits as plans without completion controls', () => {
    render(<TodayHabitList habits={[habit({ name: 'Future habit' })]} completions={[]} dateKey="2026-08-04" todayKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    expect(screen.getByText(/future habits are shown for planning/i)).toBeVisible();
    fireEvent.click(screen.getByText('Uncategorized'));
    expect(screen.getByText('Planned')).toBeVisible();
  });
});
