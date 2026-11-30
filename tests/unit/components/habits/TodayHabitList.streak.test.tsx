import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(() => new Promise(() => {})) }));
vi.mock('@/components/habits/YesNoHabit', () => ({ YesNoHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));

const TODAY = '2026-08-26';
const habit = (overrides: Partial<Habit>): Habit => ({ id: 'habit', user_id: 'user', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const done = (habitId: string, date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: `${habitId}:${date}`, habit_id: habitId, completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
const rowOf = (name: string) => screen.getByText(name).closest('[data-habit-row]') as HTMLElement;

beforeEach(() => window.localStorage.clear());

describe('TodayHabitList streak chip', () => {
  it('shows the on-time streak as of the viewed date, and hides it below 2', () => {
    const habits = [habit({ id: 'run', name: 'Run', created_at: '2026-08-23T00:00:00Z' }), habit({ id: 'new', name: 'New', created_at: '2026-08-25T00:00:00Z' })];
    const history = [done('run', '2026-08-23'), done('run', '2026-08-24'), done('run', '2026-08-25'), done('new', '2026-08-25')];
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    // Today still undone does not break it.
    expect(within(rowOf('Run')).getByRole('img', { name: '3-day streak' })).toHaveTextContent('🔥 3');
    expect(within(rowOf('New')).queryByRole('img', { name: /streak/ })).toBeNull();
  });

  it('never shows the streak alongside Late', () => {
    // Done on the 20th–23rd, then missed the 24th and 25th: late, and the streak is broken.
    const history = ['2026-08-20', '2026-08-21', '2026-08-22', '2026-08-23'].map((date) => done('late', date));
    render(<TodayHabitList habits={[habit({ id: 'late', name: 'Stretch' })]} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(rowOf('Stretch')).toHaveTextContent('Late 2d');
    expect(within(rowOf('Stretch')).queryByRole('img', { name: /streak/ })).toBeNull();
  });

  it('a late weekly habit shows only Late, even with met weeks behind it', () => {
    const gym = habit({ id: 'gym', name: 'Gym', schedule_type: 'times_per_week', schedule_config: { times: 3 } });
    // Saturday 2026-08-29: this week can no longer reach 3; the two weeks before were met.
    const history = ['2026-08-11', '2026-08-12', '2026-08-13', '2026-08-18', '2026-08-19', '2026-08-20'].map((date) => done('gym', date));
    render(<TodayHabitList habits={[gym]} completions={[]} lateHistory={history} dateKey="2026-08-29" todayKey="2026-08-29" timeZone="UTC" userId="user" />);
    expect(rowOf('Gym')).toHaveTextContent(/Late \dd/);
    expect(within(rowOf('Gym')).queryByRole('img', { name: /streak/ })).toBeNull();
  });

  it('marks a streak reaching the start of the loaded history with "+"', () => {
    const history: HabitCompletion[] = [];
    for (let day = new Date('2026-06-01T00:00:00Z'); day.toISOString().slice(0, 10) < TODAY; day.setUTCDate(day.getUTCDate() + 1)) history.push(done('old', day.toISOString().slice(0, 10)));
    render(<TodayHabitList habits={[habit({ id: 'old', name: 'Old habit', created_at: '2026-01-01T00:00:00Z' })]} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(within(rowOf('Old habit')).getByRole('img', { name: /-day streak or more$/ })).toHaveTextContent(/🔥 \d+\+/);
  });

  it('does not count a done-late day', () => {
    const history = [done('run', '2026-08-23'), done('run', '2026-08-24', { completed_late: true }), done('run', '2026-08-25')];
    render(<TodayHabitList habits={[habit({ id: 'run', name: 'Run' })]} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(within(rowOf('Run')).queryByRole('img', { name: /streak/ })).toBeNull();
  });
});

describe('TodayHabitList done late', () => {
  it('labels a done-late entry on its own day with the weekday it was ticked', () => {
    const mondays = habit({ id: 'mon', name: 'Monday run', schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true });
    const entry = done('mon', '2026-08-24', { completed_late: true, completed_at: '2026-08-26T09:00:00Z' });
    render(<TodayHabitList habits={[mondays]} completions={[entry]} dateKey="2026-08-24" todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(rowOf('Monday run')).toHaveTextContent('Done late · ticked Wed');
    expect(screen.getByTitle('Done late')).toBeInTheDocument();
  });

  it('says only "Done late" when the tick time is unknown', () => {
    const mondays = habit({ id: 'mon', name: 'Monday run', schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true });
    render(<TodayHabitList habits={[mondays]} completions={[done('mon', '2026-08-24', { completed_late: true })]} dateKey="2026-08-24" todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(screen.getByTitle('Done late')).toHaveTextContent(/^Done late$/);
  });
});
