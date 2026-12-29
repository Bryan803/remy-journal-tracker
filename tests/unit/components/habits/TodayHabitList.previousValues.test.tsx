import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(() => new Promise(() => {})) }));

const MONDAY = '2026-08-24';
const TUESDAY = '2026-08-25';
const habit = (overrides: Partial<Habit>): Habit => ({ id: 'habit', user_id: 'user', category_id: null, name: 'Habit', description: null, type: 'count', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const entry = (habitId: string, date: string, value: number | null, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: `${habitId}:${date}`, habit_id: habitId, completed_date: date, completed: false, value, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
const cardio = habit({ id: 'cardio', name: 'Cardio', target_value: 80, target_unit: 'Minutes', increment_step: 20, schedule_type: 'times_per_week', schedule_config: { times: 2 } });
const weight = habit({ id: 'weight', name: 'Weight', type: 'tracker', tracker_mode: 'number' });

const list = (habits: Habit[], completions: HabitCompletion[], dateKey = TUESDAY, lateHistory?: HabitCompletion[]) =>
  render(<TodayHabitList habits={habits} completions={completions} lateHistory={lateHistory} dateKey={dateKey} todayKey={dateKey} timeZone="UTC" userId="user" />);
const count = () => within(screen.getByTestId('habit-count-cardio'));

beforeEach(() => { vi.clearAllMocks(); window.localStorage.clear(); });

describe('weekly count carried through the week', () => {
  it('keeps an unfinished count and saves the running total on the new day', () => {
    list([cardio], [entry('cardio', MONDAY, 20)]);
    expect(count().getByText('20 / 80 Minutes')).toBeInTheDocument();
    fireEvent.change(count().getByRole('textbox'), { target: { value: '60' } });
    fireEvent.keyDown(count().getByRole('textbox'), { key: 'Enter' });
    expect(recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'cardio', dateKey: TUESDAY, completed: true, value: 80 }));
    expect(screen.getByText('1 / 2 this week')).toBeInTheDocument();
  });

  it('keeps the count when the day only has a note', () => {
    list([cardio], [entry('cardio', MONDAY, 20), entry('cardio', TUESDAY, null, { note: 'Rest day' })]);
    expect(count().getByText('20 / 80 Minutes')).toBeInTheDocument();
  });

  it("uses the day's own number once it has one, zero included", () => {
    list([cardio], [entry('cardio', MONDAY, 20), entry('cardio', TUESDAY, 0)]);
    expect(count().getByText('0 / 80 Minutes')).toBeInTheDocument();
  });

  it('starts at 0 after a finished session', () => {
    list([cardio], [entry('cardio', MONDAY, 80, { completed: true })]);
    expect(count().getByText('0 / 80 Minutes')).toBeInTheDocument();
  });

  it('starts at 0 in a new week', () => {
    list([cardio], [entry('cardio', '2026-08-23', 20)], MONDAY);
    expect(count().getByText('0 / 80 Minutes')).toBeInTheDocument();
  });

  it('leaves daily counts alone', () => {
    list([{ ...cardio, schedule_type: 'daily', schedule_config: {} }], [entry('cardio', MONDAY, 20)]);
    expect(count().getByText('0 / 80 Minutes')).toBeInTheDocument();
  });
});

describe('number tracker placeholder', () => {
  const field = () => screen.getByRole('textbox', { name: /^Value/ });

  it('shows the example until there is an earlier entry', () => {
    list([weight], [], TUESDAY, [entry('weight', '2026-08-26', 90)]);
    expect(field()).toHaveAttribute('placeholder', '0 or -1.5');
  });

  it('shows the last value, zero included, without filling it in', () => {
    list([weight], [], TUESDAY, [entry('weight', '2026-08-10', 94.73), entry('weight', '2026-08-20', 0)]);
    expect(field()).toHaveAttribute('placeholder', '0');
    expect(field()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save value' })).toBeDisabled();
  });
});
