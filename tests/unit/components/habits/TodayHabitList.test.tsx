import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/components/habits/YesNoHabit', () => ({
  YesNoHabit: ({ habit, completion, dateKey, onUpdate }: { habit: Habit; completion: HabitCompletion | null; dateKey: string; onUpdate: (completion: HabitCompletion) => void }) => <div>{habit.name}<button type="button" aria-label={`Toggle ${habit.name}`} onClick={() => onUpdate({ id: `c-${habit.id}`, habit_id: habit.id, completed_date: dateKey, completed: !completion?.completed, value: null, input_text: null, input_image_url: null, created_at: '' })} /></div>,
}));
vi.mock('@/components/habits/TrackerHabit', () => ({ TrackerHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/CountHabit', () => ({ CountHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/TimedHabit', () => ({ TimedHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/TimeHabit', () => ({ TimeHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));
vi.mock('@/components/habits/InputHabit', () => ({ InputHabit: ({ habit }: { habit: Habit }) => <div>{habit.name}</div> }));

const habit = (overrides: Partial<Habit>): Habit => ({ id: overrides.id ?? 'habit', user_id: 'user', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const completion = (overrides: Partial<HabitCompletion>): HabitCompletion => ({ id: 'completion', habit_id: 'habit', completed_date: '2026-08-03', completed: false, value: null, input_text: null, input_image_url: null, created_at: '', ...overrides });

describe('TodayHabitList shared completion semantics', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it('counts only target-reaching Count/Timed habits as completed for the selected date key', () => {
    const habits = [habit({ id: 'count-incomplete', name: 'Count incomplete', type: 'count', target_value: 3 }), habit({ id: 'timed-complete', name: 'Timed complete', type: 'timed', target_value: 60 })];
    const completions = [completion({ habit_id: 'count-incomplete', completed: true, value: 1 }), completion({ id: 'timed', habit_id: 'timed-complete', completed: false, value: 60 })];
    render(<TodayHabitList habits={habits} completions={completions} dateKey="2026-08-03" timeZone="Asia/Bangkok" userId="user" />);
    expect(screen.getByText('1 of 2 today')).toBeInTheDocument();
  });

  it('does not carry completions into another selected date', async () => {
    const dailyHabit = habit({ id: 'daily', name: 'Daily habit' });
    const done = completion({ habit_id: 'daily', completed: true, completed_date: '2026-08-03' });
    const { rerender } = render(<TodayHabitList key="2026-08-03" habits={[dailyHabit]} completions={[done]} dateKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    expect(screen.getByText('1 of 1 today')).toBeInTheDocument();
    rerender(<TodayHabitList key="2026-08-04" habits={[dailyHabit]} completions={[]} dateKey="2026-08-04" timeZone="Asia/Jakarta" userId="user" />);
    expect(await screen.findByText('0 of 1 today')).toBeInTheDocument();
  });

  it('opens category groups by default on a light day and toggles them independently', () => {
    const habits = [
      habit({ id: 'health', name: 'Walk', category_id: 'health', categories: { id: 'health', user_id: 'user', name: 'Health', color: '#4f8a68', created_at: '' } } as Partial<Habit>),
      habit({ id: 'focus', name: 'Read', category_id: 'focus', categories: { id: 'focus', user_id: 'user', name: 'Focus', color: '#8a6c4f', created_at: '' } } as Partial<Habit>),
    ];
    render(<TodayHabitList habits={habits} completions={[]} dateKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    const healthToggle = screen.getByRole('button', { name: /Health/ });
    const focusToggle = screen.getByRole('button', { name: /Focus/ });
    // Two groups → open by default.
    expect(healthToggle).toHaveAttribute('aria-expanded', 'true');
    expect(focusToggle).toHaveAttribute('aria-expanded', 'true');
    // Collapsing one leaves the other open.
    fireEvent.click(healthToggle);
    expect(healthToggle).toHaveAttribute('aria-expanded', 'false');
    expect(focusToggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders future habits as plans without completion controls', () => {
    render(<TodayHabitList habits={[habit({ name: 'Future habit' })]} completions={[]} dateKey="2026-08-04" todayKey="2026-08-03" timeZone="Asia/Jakarta" userId="user" />);
    expect(screen.getByText(/future habits are shown for planning/i)).toBeVisible();
    // A single group is open by default, so the planned row is visible without a click.
    expect(screen.getByText('Planned')).toBeVisible();
  });
});

describe('TodayHabitList late badges', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());
  const TODAY = '2026-08-26';
  const history = [completion({ id: 'h1', habit_id: 'late', completed: true, completed_date: '2026-08-22' }), completion({ id: 'h2', habit_id: 'ontime', completed: true, completed_date: '2026-08-25' })];
  const habits = [habit({ id: 'late', name: 'Late habit' }), habit({ id: 'ontime', name: 'On-time habit' })];
  const rowOf = (name: string) => screen.getByText(name).closest('[data-habit-row]') as HTMLElement;

  it('late habit shows Late 3d on Home', () => {
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(rowOf('Late habit')).toHaveTextContent('Late 3d');
    expect(screen.getByText('Late 3 days')).toHaveClass('sr-only');
  });

  it('on-time habit shows none', () => {
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(rowOf('On-time habit')).not.toHaveTextContent(/Late \d+d/);
    expect(screen.getAllByText(/Late \d+d/)).toHaveLength(1);
  });

  it('a habit done today shows none', () => {
    const today = completion({ id: 't', habit_id: 'late', completed: true, completed_date: TODAY });
    render(<TodayHabitList habits={habits} completions={[today]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });

  it('shows no badges when not viewing today', () => {
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey="2026-08-25" todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });

  it('shows no badges without loaded history', () => {
    render(<TodayHabitList habits={habits} completions={[]} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" />);
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });
});

describe('TodayHabitList break days', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());
  const TODAY = '2026-08-26';
  const history = [completion({ id: 'h1', habit_id: 'late', completed: true, completed_date: '2026-08-22' })];
  const habits = [habit({ id: 'late', name: 'Late habit' })];

  it('on a break day shows the paused line and no late badges, but still lists habits for optional logging', () => {
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" breakDays={[TODAY]} />);
    expect(screen.getByText('Habits are paused while you’re away.')).toBeVisible();
    expect(screen.getByText('Late habit')).toBeVisible();
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });

  it('late habit badges subtract earlier break days', () => {
    render(<TodayHabitList habits={habits} completions={[]} lateHistory={history} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" breakDays={['2026-08-23', '2026-08-24']} />);
    expect(screen.getByText('Late 1d')).toBeInTheDocument();
  });

  it('a weekly habit in an all-break week reads "On break" instead of 0/0', () => {
    const weekly = habit({ id: 'weekly', name: 'Swim', schedule_type: 'times_per_week', schedule_config: { times: 2 } });
    const week = ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30'];
    render(<TodayHabitList habits={[weekly]} completions={[]} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" userId="user" breakDays={week} />);
    expect(screen.getByText('On break this week')).toBeInTheDocument();
    expect(screen.queryByText(/0 \/ 0/)).toBeNull();
  });
});

describe('TodayHabitList row order while a group is open', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => { window.localStorage.clear(); vi.useRealTimers(); });
  const DAY = '2026-08-03';
  const a = habit({ id: 'a', name: 'Alpha' });
  const b = habit({ id: 'b', name: 'Bravo' });
  const c = habit({ id: 'c', name: 'Charlie' });
  const done = (id: string) => completion({ id: `c-${id}`, habit_id: id, completed: true, completed_date: DAY });
  const order = () => [...document.querySelectorAll('[data-habit-row]')].map((row) => row.getAttribute('data-habit-row'));
  const groupToggle = () => screen.getByRole('button', { name: /Uncategorized/ });
  const renderList = (habits: Habit[], completions: HabitCompletion[] = []) => <TodayHabitList habits={habits} completions={completions} dateKey={DAY} timeZone="UTC" userId="user" />;

  it('keeps the row in place when a habit is ticked in an open group', () => {
    render(renderList([a, b, c]));
    expect(order()).toEqual(['a', 'b', 'c']);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Alpha' }));
    expect(screen.getByText('1 of 3 today')).toBeInTheDocument();
    expect(order()).toEqual(['a', 'b', 'c']);
  });

  it('keeps the row in place when a habit is unticked in an open group', () => {
    render(renderList([a, b, c], [done('a')]));
    expect(order()).toEqual(['b', 'c', 'a']);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Alpha' }));
    expect(screen.getByText('0 of 3 today')).toBeInTheDocument();
    expect(order()).toEqual(['b', 'c', 'a']);
  });

  it('re-sorts completed habits to the end when the group is collapsed and reopened', () => {
    render(renderList([a, b, c]));
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Alpha' }));
    expect(order()).toEqual(['a', 'b', 'c']);
    fireEvent.click(groupToggle());
    expect(order()).toEqual([]);
    fireEvent.click(groupToggle());
    expect(order()).toEqual(['b', 'c', 'a']);
  });

  it('does not re-sort when new props arrive without a remount', () => {
    const { rerender } = render(renderList([a, b, c]));
    rerender(renderList([a, b, c], [done('a')]));
    expect(order()).toEqual(['a', 'b', 'c']);
  });

  it('appends a habit that appears while open and drops a removed one', () => {
    const { rerender } = render(renderList([a, b], [done('a')]));
    expect(order()).toEqual(['b', 'a']);
    const d = habit({ id: 'd', name: 'Delta' });
    rerender(renderList([a, b, d], [done('a')]));
    expect(order()).toEqual(['b', 'a', 'd']);
    rerender(renderList([a, d], [done('a')]));
    expect(order()).toEqual(['a', 'd']);
  });

  it('captures the order when a group is restored open from storage', () => {
    vi.useFakeTimers();
    window.localStorage.setItem('remy_home_group_uncategorized', 'open');
    // Nine habits across three groups make a dense day, so groups start collapsed until storage is read.
    const category = (id: string) => ({ category_id: id, categories: { id, user_id: 'user', name: id, color: '#4f8a68', created_at: '' } }) as Partial<Habit>;
    const many = [
      ...Array.from({ length: 9 }, (_, index) => habit({ id: `h${index}`, name: `Habit ${index}` })),
      habit({ id: 'x', name: 'Other X', ...category('Xcat') }),
      habit({ id: 'y', name: 'Other Y', ...category('Ycat') }),
    ];
    render(renderList(many, [done('h0')]));
    expect(order()).toEqual([]);
    act(() => { vi.runAllTimers(); });
    const restored = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h0'];
    expect(order()).toEqual(restored);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Habit 1' }));
    expect(order()).toEqual(restored);
  });
});
