import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitBlockControl, TaskBlockControl } from '@/components/planner/BlockControls';
import type { PlannerBlockTaskStatus, PlannerHabitCompletion } from '@/types/planner';
import type { Habit } from '@/types/database';

const completions = vi.hoisted(() => ({ recordCompletion: vi.fn() }));
vi.mock('@/lib/habits/completions', () => completions);
const dayTasks = vi.hoisted(() => ({ setDayTaskCompleted: vi.fn(), updateDayTaskProgress: vi.fn(), completeDayTaskAtTime: vi.fn() }));
vi.mock('@/actions/day-tasks', () => dayTasks);

const TODAY = '2026-08-26';
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

const habit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h1', user_id: 'user', category_id: null, name: 'Read', description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides,
});
const completion = (overrides: Partial<PlannerHabitCompletion> = {}): PlannerHabitCompletion => ({
  id: 'c1', habit_id: 'h1', completed_date: TODAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false,
  created_at: '', done: true, ...overrides,
});
const status = (overrides: Partial<PlannerBlockTaskStatus> = {}): PlannerBlockTaskStatus => ({
  id: 't1', name: 'Write report', task_date: '2026-08-24', type: 'yes_no', target_value: null, target_unit: null,
  current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null,
  state_date: null, done: false, ...overrides,
});
const mark = () => document.querySelector('.status-mark') as HTMLElement;
const isDone = () => mark().classList.contains('status-mark--done');

beforeEach(() => vi.clearAllMocks());

describe('HabitBlockControl', () => {
  const renderHabit = (props: { habit?: Habit; completion?: PlannerHabitCompletion; dateKey?: string; onDone?: () => void } = {}) => {
    const onDone = props.onDone ?? vi.fn();
    const view = render(<HabitBlockControl habit={props.habit ?? habit()} dateKey={props.dateKey ?? TODAY} todayKey={TODAY} completion={props.completion} onDone={onDone} />);
    return { ...view, onDone };
  };

  it('shows a seeded done completion as done', () => {
    renderHabit({ completion: completion() });
    expect(screen.getByRole('button', { name: 'Mark Read incomplete' })).toHaveAttribute('aria-pressed', 'true');
    expect(isDone()).toBe(true);
  });

  it('shows no completion as not done', () => {
    renderHabit();
    expect(screen.getByRole('button', { name: 'Mark Read complete' })).toHaveAttribute('aria-pressed', 'false');
    expect(isDone()).toBe(false);
  });

  it('unticks a done habit after reload by sending completed: false', async () => {
    completions.recordCompletion.mockResolvedValue({ data: completion({ completed: false, done: false }), error: null });
    const { onDone } = renderHabit({ completion: completion() });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read incomplete' }));
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', dateKey: TODAY, completed: false }));
    await screen.findByRole('button', { name: 'Mark Read complete' });
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps the same mark mounted when flipping to done so its draw animation plays', async () => {
    completions.recordCompletion.mockResolvedValue({ data: completion(), error: null });
    renderHabit();
    const before = mark();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read complete' }));
    await screen.findByRole('button', { name: 'Mark Read incomplete' });
    expect(mark()).toBe(before);
    expect(isDone()).toBe(true);
  });

  it('shows a partial count as not done and opens the stepper at the logged value', () => {
    renderHabit({ habit: habit({ type: 'count', target_value: 8, target_unit: 'glasses' }), completion: completion({ value: 3, done: false }) });
    expect(isDone()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    expect(screen.getByRole('dialog', { name: 'Log Read' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Read value' })).toHaveValue('3');
  });

  it('opens the stepper at 0, not the target, when nothing is logged', () => {
    renderHabit({ habit: habit({ type: 'count', target_value: 8 }) });
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    expect(screen.getByRole('textbox', { name: 'Read value' })).toHaveValue('0');
  });

  it('logs a count and is done only at target', async () => {
    const countHabit = habit({ type: 'count', target_value: 2 });
    completions.recordCompletion.mockResolvedValue({ data: completion({ value: 2, done: false }), error: null });
    renderHabit({ habit: countHabit, completion: completion({ value: 1, done: false }) });
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Read value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', completed: true, value: 2 }));
    await screen.findByRole('button', { name: 'Log Read, done' });
    expect(isDone()).toBe(true);
  });

  it('logging a count below target sends completed: false, like Home', async () => {
    completions.recordCompletion.mockResolvedValue({ data: completion({ completed: false, value: 3, done: false }), error: null });
    renderHabit({ habit: habit({ type: 'count', target_value: 8 }), completion: completion({ completed: false, value: 2, done: false }) });
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Read value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', completed: false, value: 3 }));
    await screen.findByRole('button', { name: 'Log Read' });
    expect(isDone()).toBe(false);
  });

  it('resyncs from new props', () => {
    const { rerender, onDone } = renderHabit();
    expect(isDone()).toBe(false);
    rerender(<HabitBlockControl habit={habit()} dateKey={TODAY} todayKey={TODAY} completion={completion()} onDone={onDone} />);
    expect(screen.getByRole('button', { name: 'Mark Read incomplete' })).toBeInTheDocument();
    rerender(<HabitBlockControl habit={habit()} dateKey={TODAY} todayKey={TODAY} completion={completion({ completed: false, done: false })} onDone={onDone} />);
    expect(screen.getByRole('button', { name: 'Mark Read complete' })).toBeInTheDocument();
  });

  it('shows a visible error beside the mark when a save fails, and clears it on the next attempt', async () => {
    completions.recordCompletion.mockResolvedValueOnce({ data: null, error: new Error('Nope') });
    const { onDone } = renderHabit({ completion: completion() });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read incomplete' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nope');
    expect(alert).not.toHaveClass('sr-only');
    expect(alert).toHaveClass('planner-occurrence-error');
    expect(screen.getByRole('button', { name: 'Mark Read incomplete' })).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    const retry = deferred<{ data: unknown; error: null }>();
    completions.recordCompletion.mockReturnValueOnce(retry.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read incomplete' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => retry.resolve({ data: completion({ completed: false, done: false }), error: null }));
  });

  it('a fast tick then untick never flashes the first save back from a late refresh', async () => {
    const onDone = vi.fn();
    completions.recordCompletion.mockResolvedValueOnce({ data: completion(), error: null });
    const { rerender } = render(<HabitBlockControl habit={habit()} dateKey={TODAY} todayKey={TODAY} completion={undefined} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read complete' }));
    await screen.findByRole('button', { name: 'Mark Read incomplete' });
    const untick = deferred<{ data: unknown; error: null }>();
    completions.recordCompletion.mockReturnValueOnce(untick.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read incomplete' }));
    // Refresh 1 (the tick) lands while the untick is still saving.
    rerender(<HabitBlockControl habit={habit()} dateKey={TODAY} todayKey={TODAY} completion={completion()} onDone={onDone} />);
    await act(async () => untick.resolve({ data: completion({ completed: false, done: false }), error: null }));
    expect(isDone()).toBe(false);
    // Refresh 2 (the untick) then lands.
    rerender(<HabitBlockControl habit={habit()} dateKey={TODAY} todayKey={TODAY} completion={completion({ completed: false, done: false })} onDone={onDone} />);
    expect(isDone()).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it('a stepper failure keeps the popover open with the error, and reopening clears it', async () => {
    completions.recordCompletion.mockResolvedValue({ data: null, error: new Error('Not applicable') });
    renderHabit({ habit: habit({ type: 'count', target_value: 3 }), completion: completion({ value: 1, done: false }) });
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Read value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not applicable');
    expect(screen.getByRole('dialog', { name: 'Log Read' })).toBeInTheDocument();
    expect(isDone()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Read value' })).toHaveValue('1');
  });

  it('moves focus into the popover on open; Escape closes it and returns focus to the mark', () => {
    renderHabit({ habit: habit({ type: 'count', target_value: 3 }) });
    const anchor = screen.getByRole('button', { name: /^Log Read/ });
    fireEvent.click(anchor);
    const input = screen.getByRole('textbox', { name: 'Read value' });
    expect(input).toHaveFocus();
    const onDocumentKey = vi.fn();
    document.addEventListener('keydown', onDocumentKey);
    fireEvent.keyDown(input, { key: 'Escape' });
    document.removeEventListener('keydown', onDocumentKey);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(anchor).toHaveFocus();
    // Escape is used up by the popover; nothing else on the page reacts to it.
    expect(onDocumentKey).not.toHaveBeenCalled();
  });

  it('a press anywhere outside closes the popover, even where propagation is stopped', () => {
    render(<>
      <HabitBlockControl habit={habit({ type: 'count', target_value: 3 })} dateKey={TODAY} todayKey={TODAY} completion={undefined} onDone={vi.fn()} />
      <div data-testid="other" onPointerDown={(event) => event.stopPropagation()}>other block</div>
    </>);
    fireEvent.click(screen.getByRole('button', { name: /^Log Read/ }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Increase Read value' }));
    expect(screen.getByRole('dialog', { name: 'Log Read' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByTestId('other'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['input', habit({ type: 'input' })],
    ['time', habit({ type: 'time' })],
    ['timed', habit({ type: 'timed', target_value: 30 })],
    ['choice tracker', habit({ type: 'tracker', tracker_mode: 'choice' })],
  ])('a %s habit shows its seeded status read-only, with no button and no write', (_label, item) => {
    const { rerender, onDone } = renderHabit({ habit: item, completion: completion() });
    const before = mark();
    expect(screen.getByRole('img', { name: 'Read complete' })).toBeInTheDocument();
    expect(isDone()).toBe(true);
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.click(before);
    rerender(<HabitBlockControl habit={item} dateKey={TODAY} todayKey={TODAY} completion={completion({ completed: false, done: false })} onDone={onDone} />);
    expect(screen.getByRole('img', { name: 'Read not complete' })).toBeInTheDocument();
    expect(isDone()).toBe(false);
    expect(mark()).toBe(before);
    expect(completions.recordCompletion).not.toHaveBeenCalled();
  });

  it('a yes/no habit still toggles with one tap', () => {
    completions.recordCompletion.mockResolvedValue({ data: completion(), error: null });
    renderHabit();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Read complete' }));
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', completed: true }));
  });

  it('keeps future days read-only', () => {
    renderHabit({ dateKey: '2026-08-28' });
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('TaskBlockControl', () => {
  // Writes go to the profile's current day, worked out at save time.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`)); });
  afterEach(() => vi.useRealTimers());
  const renderTask = (task: PlannerBlockTaskStatus, timeZone = 'UTC') => render(<TaskBlockControl task={task} timeZone={timeZone} />);

  it('yes/no ticks for today and shows done straight away', async () => {
    const save = deferred<{ data: unknown; error: null }>();
    dayTasks.setDayTaskCompleted.mockReturnValue(save.promise);
    renderTask(status());
    const before = mark();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('t1', TODAY, true);
    expect(screen.getByRole('button', { name: 'Mark Write report incomplete' })).toHaveAttribute('aria-pressed', 'true');
    expect(mark()).toBe(before);
    expect(isDone()).toBe(true);
    await act(async () => save.resolve({ data: { completed_at: '2026-08-26T10:00:00Z' }, error: null }));
    expect(isDone()).toBe(true);
  });

  it('yes/no unticks a done task for today', async () => {
    dayTasks.setDayTaskCompleted.mockResolvedValue({ data: { completed_at: null }, error: null });
    renderTask(status({ completed_at: '2026-08-25T10:00:00Z', done: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report incomplete' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('t1', TODAY, false);
    await screen.findByRole('button', { name: 'Mark Write report complete' });
    expect(isDone()).toBe(false);
  });

  it('a linked list task ticks the same way', async () => {
    dayTasks.setDayTaskCompleted.mockResolvedValue({ data: { completed_at: '2026-08-26T10:00:00Z' }, error: null });
    renderTask(status({ source_task_id: 'list-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('t1', TODAY, true);
    await vi.waitFor(() => expect(isDone()).toBe(true));
  });

  it('a save after midnight writes the new day in the profile timezone', async () => {
    dayTasks.setDayTaskCompleted.mockResolvedValue({ data: { completed_at: 'x' }, error: null });
    // 18:00 UTC on the 26th is already 01:00 on the 27th in Jakarta (UTC+7).
    vi.setSystemTime(new Date(`${TODAY}T18:00:00Z`));
    renderTask(status(), 'Asia/Jakarta');
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('t1', '2026-08-27', true);
    await vi.waitFor(() => expect(isDone()).toBe(true));
  });

  it('reverts and shows a visible error when a tick fails', async () => {
    dayTasks.setDayTaskCompleted.mockResolvedValue({ data: null, error: new Error('Could not save') });
    renderTask(status());
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.getByRole('alert')).not.toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Mark Write report complete' })).toHaveAttribute('aria-pressed', 'false');
    expect(isDone()).toBe(false);
  });

  it('reverts when the action throws', async () => {
    dayTasks.setDayTaskCompleted.mockRejectedValue(new Error('offline'));
    renderTask(status());
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(isDone()).toBe(false);
  });

  it('track opens a stepper pre-filled with the current value and logs progress for today', async () => {
    dayTasks.updateDayTaskProgress.mockResolvedValue({ data: { current_value: 5 }, error: null });
    renderTask(status({ type: 'track', target_value: 5, target_unit: 'pages', current_value: 4 }));
    expect(isDone()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Log Write report/ }));
    expect(screen.getByRole('dialog', { name: 'Log Write report' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Write report value' })).toHaveValue('4');
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(dayTasks.updateDayTaskProgress).toHaveBeenCalledWith('t1', TODAY, 5);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(isDone()).toBe(true);
    expect(screen.getByRole('button', { name: 'Log Write report, done' })).toBeInTheDocument();
  });

  it('track below target stays not done, and lowering a done value un-completes it', async () => {
    dayTasks.updateDayTaskProgress.mockResolvedValue({ data: { current_value: 4 }, error: null });
    renderTask(status({ type: 'track', target_value: 5, current_value: 5, done: true }));
    expect(isDone()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Log Write report/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(dayTasks.updateDayTaskProgress).toHaveBeenCalledWith('t1', TODAY, 4);
    await vi.waitFor(() => expect(isDone()).toBe(false));
  });

  it('track failure reverts and keeps the popover open with the error', async () => {
    dayTasks.updateDayTaskProgress.mockResolvedValue({ data: null, error: new Error('Nope') });
    renderTask(status({ type: 'track', target_value: 1, current_value: 0 }));
    fireEvent.click(screen.getByRole('button', { name: /^Log Write report/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nope');
    expect(screen.getByRole('dialog', { name: 'Log Write report' })).toBeInTheDocument();
    expect(isDone()).toBe(false);
  });

  it('time opens a time input defaulting to now and saves it for today', async () => {
    vi.setSystemTime(new Date('2026-08-26T14:05:00Z'));
    dayTasks.completeDayTaskAtTime.mockResolvedValue({ data: { completed_time: '14:05' }, error: null });
    renderTask(status({ type: 'time' }));
    fireEvent.click(screen.getByRole('button', { name: /^Log Write report/ }));
    const input = screen.getByLabelText('Completed time for Write report');
    expect(input).toHaveValue('14:05');
    expect(input).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(dayTasks.completeDayTaskAtTime).toHaveBeenCalledWith('t1', TODAY, '14:05');
    await vi.waitFor(() => expect(isDone()).toBe(true));
  });

  it('uses the loaded done for a track task until it is edited here', () => {
    renderTask(status({ type: 'track', target_value: 5, current_value: 3, done: true }));
    expect(isDone()).toBe(true);
  });

  it('an open popover keeps its draft when fresh props arrive', () => {
    const { rerender } = renderTask(status({ type: 'track', target_value: 5, current_value: 1 }));
    fireEvent.click(screen.getByRole('button', { name: /^Log Write report/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    rerender(<TaskBlockControl task={status({ type: 'track', target_value: 5, current_value: 2 })} timeZone="UTC" />);
    expect(screen.getByRole('textbox', { name: 'Write report value' })).toHaveValue('3');
    expect(screen.getByRole('dialog', { name: 'Log Write report' })).toBeInTheDocument();
  });

  it('time opens with the recorded time when set', async () => {
    dayTasks.completeDayTaskAtTime.mockResolvedValue({ data: { completed_time: '08:15' }, error: null });
    renderTask(status({ type: 'time', completed_time: '07:30:00', done: true }));
    expect(isDone()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Log Write report, done' }));
    const input = screen.getByLabelText('Completed time for Write report');
    expect(input).toHaveValue('07:30');
    fireEvent.change(input, { target: { value: '08:15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(dayTasks.completeDayTaskAtTime).toHaveBeenCalledWith('t1', TODAY, '08:15');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('resyncs from new props', () => {
    const { rerender } = renderTask(status());
    rerender(<TaskBlockControl task={status({ completed_at: 'x', done: true })} timeZone="UTC" />);
    expect(screen.getByRole('button', { name: 'Mark Write report incomplete' })).toBeInTheDocument();
    rerender(<TaskBlockControl task={status()} timeZone="UTC" />);
    expect(screen.getByRole('button', { name: 'Mark Write report complete' })).toBeInTheDocument();
  });

  it('keeps the optimistic mark while a save is in flight, and never applies props that predate it', async () => {
    dayTasks.setDayTaskCompleted.mockResolvedValueOnce({ data: { completed_at: 'x' }, error: null });
    const { rerender } = renderTask(status());
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    await screen.findByRole('button', { name: 'Mark Write report incomplete' });
    const untick = deferred<{ data: unknown; error: null }>();
    dayTasks.setDayTaskCompleted.mockReturnValueOnce(untick.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report incomplete' }));
    expect(isDone()).toBe(false);
    // The tick's fresh data (a different key: done) lands while the untick is saving: held back.
    rerender(<TaskBlockControl task={status({ completed_at: 'x', done: true })} timeZone="UTC" />);
    expect(isDone()).toBe(false);
    await act(async () => untick.resolve({ data: { completed_at: null }, error: null }));
    // It predates the untick, so it is not applied once the untick settles either.
    expect(isDone()).toBe(false);
    rerender(<TaskBlockControl task={status()} timeZone="UTC" />);
    expect(isDone()).toBe(false);
    // Later fresh data is followed again.
    rerender(<TaskBlockControl task={status({ completed_at: 'y', done: true })} timeZone="UTC" />);
    expect(isDone()).toBe(true);
  });
});
