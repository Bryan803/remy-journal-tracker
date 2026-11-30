import { describe, expect, it, vi } from 'vitest';
import { createHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { recordCompletion } from '@/lib/habits/completions';
import { deferViewRefresh } from '@/lib/deferred-view-refresh';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
vi.mock('@/lib/deferred-view-refresh', () => ({ deferViewRefresh: vi.fn(), currentNavigation: () => 4 }));
const habit = { id: 'h', type: 'yes_no' } as Habit;
const day = '2026-08-03';
const original: HabitCompletion = { id: 'c', habit_id: 'h', completed_date: day, completed: false, value: null, input_text: null, input_image_url: null, completed_late: false, note: 'old', created_at: '' };

describe('completion and independent note saves', () => {
  it('ignores old server responses but adopts a newer external save after settling', async () => {
    vi.mocked(recordCompletion).mockResolvedValue({ data: { ...original, completed: true, submitted_at: '2026-08-03T10:00:00Z' }, error: null });
    const store = createHabitCompletionStore([original]);
    store.request(habit, day, { completed: true });
    await Promise.resolve(); await Promise.resolve();
    store.mergeServerRows([{ ...original, submitted_at: '2026-08-03T09:00:00Z' }]);
    expect(store.getSnapshot()[0].completed).toBe(true);
    store.mergeServerRows([{ ...original, submitted_at: '2026-08-03T11:00:00Z' }]);
    expect(store.getSnapshot()[0].completed).toBe(false);
    vi.mocked(recordCompletion).mockResolvedValue({ data: null, error: new Error('save failed') });
    store.request(habit, day, { completed: true });
    await Promise.resolve(); await Promise.resolve();
    expect(store.getSnapshot()[0].completed).toBe(false);
  });
  it('keeps the pending completion and newer note when a stale save response arrives', async () => {
    let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
    vi.mocked(recordCompletion).mockReturnValue(new Promise(res => { resolve = res; }));
    const store = createHabitCompletionStore([original]);
    store.request(habit, day, { completed: true });
    store.updateNote({ ...original, note: 'new note' });
    expect(store.getSnapshot()[0]).toMatchObject({ completed: true, note: 'new note' });
    resolve({ data: { ...original, completed: true }, error: null });
    await Promise.resolve(); await Promise.resolve();
    expect(store.getSnapshot()[0]).toMatchObject({ completed: true, note: 'new note' });
  });

  it('rolls back completion while keeping a separately saved note after failure', async () => {
    let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
    vi.mocked(recordCompletion).mockReturnValue(new Promise(res => { resolve = res; }));
    const store = createHabitCompletionStore([original]);
    store.request(habit, day, { completed: true });
    store.updateNote({ ...original, note: 'new note' });
    resolve({ data: null, error: new Error('save failed') });
    await Promise.resolve(); await Promise.resolve();
    expect(store.getSnapshot()[0]).toMatchObject({ completed: false, note: 'new note' });
    expect(store.status(habit.id, day)?.failed).toEqual({ completed: true });
  });
});

describe('late (carry-over) saves', () => {
  it('passes late through to recordCompletion and sets the optimistic flag only for a complete late entry', async () => {
    vi.mocked(recordCompletion).mockReturnValue(new Promise(() => {}));
    const store = createHabitCompletionStore([{ ...original, completed_late: true }]);
    store.request(habit, day, { completed: true, late: true });
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'h', dateKey: day, completed: true, late: true });
    expect(store.getSnapshot()[0].completed_late).toBe(true);
    store.updateNote({ ...original, note: 'during late save' });
    expect(store.getSnapshot()[0]).toMatchObject({ completed_late: true, note: 'during late save' });
  });
  it('clears the optimistic flag on an untick and keeps it when a late entry is re-recorded normally', () => {
    vi.mocked(recordCompletion).mockReturnValue(new Promise(() => {}));
    const store = createHabitCompletionStore([{ ...original, completed: true, completed_late: true }]);
    store.request(habit, day, { completed: false, late: true });
    expect(store.getSnapshot()[0].completed_late).toBe(false);
    const other = createHabitCompletionStore([{ ...original, completed: true, completed_late: true }]);
    other.request(habit, day, { completed: false });
    expect(other.getSnapshot()[0].completed_late).toBe(false);
    const kept = createHabitCompletionStore([{ ...original, completed: true, completed_late: true }]);
    kept.request(habit, day, { completed: true });
    expect(kept.getSnapshot()[0].completed_late).toBe(true);
    const onTime = createHabitCompletionStore([original]);
    onTime.request(habit, day, { completed: true });
    expect(onTime.getSnapshot()[0].completed_late).toBe(false);
  });
});

describe('deferred view refresh', () => {
  it('asks the server not to revalidate and schedules the refresh for the next page once a save lands', async () => {
    vi.mocked(deferViewRefresh).mockClear();
    vi.mocked(recordCompletion).mockResolvedValue({ data: { ...original, completed: true }, error: null });
    const store = createHabitCompletionStore([original], undefined, { deferViewRefresh: true });
    store.request(habit, day, { completed: true });
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'h', dateKey: day, completed: true, deferViewRefresh: true });
    expect(deferViewRefresh).not.toHaveBeenCalled();
    await Promise.resolve(); await Promise.resolve();
    expect(deferViewRefresh).toHaveBeenCalledWith(4);
  });

  it('schedules nothing when the save fails, and leaves other stores revalidating as before', async () => {
    vi.mocked(deferViewRefresh).mockClear();
    vi.mocked(recordCompletion).mockResolvedValue({ data: null, error: new Error('save failed') });
    const store = createHabitCompletionStore([original], undefined, { deferViewRefresh: true });
    store.request(habit, day, { completed: true });
    await Promise.resolve(); await Promise.resolve();
    expect(deferViewRefresh).not.toHaveBeenCalled();
    vi.mocked(recordCompletion).mockResolvedValue({ data: { ...original, completed: true }, error: null });
    const plain = createHabitCompletionStore([original]);
    plain.request(habit, day, { completed: true });
    expect(vi.mocked(recordCompletion).mock.lastCall?.[0]).not.toHaveProperty('deferViewRefresh');
    await Promise.resolve(); await Promise.resolve();
    expect(deferViewRefresh).not.toHaveBeenCalled();
  });
});

describe('optimistic to confirmed swap', () => {
  const count = { id: 'h', type: 'count', target_value: 10 } as Habit;
  const row: HabitCompletion = { ...original, value: 2, note: null, completed_time: null, tracker_response: null };
  const deferred = () => {
    const pending: Array<(value: number) => void> = [];
    vi.mocked(recordCompletion).mockReset();
    vi.mocked(recordCompletion).mockImplementation(() => new Promise((resolve) => {
      pending.push((value) => resolve({ data: { ...row, value, submitted_at: '2026-08-03T10:00:00Z', completed_at: null }, error: null }));
    }));
    return pending;
  };
  const settle = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };

  it('keeps the optimistic row object when the server confirms the same value', async () => {
    const pending = deferred();
    const store = createHabitCompletionStore([row]);
    store.request(count, day, { completed: false, value: 3 });
    const optimistic = store.getSnapshot()[0];
    expect(optimistic.value).toBe(3);
    const seen: HabitCompletion[] = [];
    store.subscribe(() => seen.push(store.getSnapshot()[0]));
    pending[0](3);
    await settle();
    expect(store.getSnapshot()[0]).toBe(optimistic);
    expect(seen.every((item) => item === optimistic)).toBe(true);
    expect(store.status('h', day)).toMatchObject({ saving: false, desired: null });
  });

  it('settles a rapid + + + - on the final value without bouncing back to an older confirm', async () => {
    const pending = deferred();
    const store = createHabitCompletionStore([row]);
    const shown: Array<number | null> = [];
    store.subscribe(() => shown.push(store.getSnapshot()[0].value));
    store.request(count, day, { completed: false, value: 3 });
    store.request(count, day, { completed: false, value: 4 });
    store.request(count, day, { completed: false, value: 5 });
    store.request(count, day, { completed: false, value: 4 });
    expect(shown).toEqual([3, 4, 5, 4]);
    pending[0](3);
    await settle();
    expect(store.getSnapshot()[0].value).toBe(4);
    expect(recordCompletion).toHaveBeenLastCalledWith(expect.objectContaining({ value: 4 }));
    pending[1](4);
    await settle();
    expect(store.getSnapshot()[0].value).toBe(4);
    expect(shown.slice(4).every((value) => value === 4)).toBe(true);
    expect(recordCompletion).toHaveBeenCalledTimes(2);
  });

  it('keeps row order and untouched rows when a row is swapped or a refresh repeats what is shown', async () => {
    const pending = deferred();
    const other: HabitCompletion = { ...row, id: 'o', habit_id: 'o' };
    const store = createHabitCompletionStore([row, other]);
    store.request(count, day, { completed: false, value: 3 });
    expect(store.getSnapshot().map((item) => item.habit_id)).toEqual(['h', 'o']);
    expect(store.getSnapshot()[1]).toBe(other);
    pending[0](3);
    await settle();
    const before = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);
    store.mergeServerRows([{ ...other, submitted_at: '2026-08-03T11:00:00Z' }]);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(before);
  });

  it('swaps a first tick to the saved id without a new list snapshot, and the next write builds on that id', async () => {
    const pending: Array<(row: HabitCompletion) => void> = [];
    vi.mocked(recordCompletion).mockReset();
    vi.mocked(recordCompletion).mockImplementation(() => new Promise((resolve) => { pending.push((data) => resolve({ data, error: null })); }));
    const store = createHabitCompletionStore([]);
    store.request(habit, day, { completed: true });
    const ticked = store.getSnapshot();
    expect(ticked[0].id).toBe(`pending:h:${day}`);
    const listener = vi.fn();
    store.subscribe(listener);
    pending[0]({ ...original, id: 'real', note: null, completed: true, completed_time: null, tracker_response: null, created_at: '2026-08-03T10:00:00Z', submitted_at: '2026-08-03T10:00:00Z', completed_at: '2026-08-03T10:00:00Z' });
    await settle();
    // Row controls hear about it (their pending flag clears), but list consumers see the same array and skip a render.
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(ticked);
    expect(store.getSnapshot()[0].id).toBe('real');
    expect(store.status('h', day)).toMatchObject({ saving: false, desired: null });
    store.request(habit, day, { completed: false });
    expect(store.getSnapshot()).not.toBe(ticked);
    expect(store.getSnapshot()[0]).toMatchObject({ id: 'real', completed: false });
  });

  it('publishes a new list snapshot when the confirm differs from what is shown', async () => {
    const pending = deferred();
    const store = createHabitCompletionStore([row]);
    store.request(count, day, { completed: false, value: 3 });
    const optimistic = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);
    pending[0](7);
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).not.toBe(optimistic);
    expect(store.getSnapshot()[0].value).toBe(7);
  });

  it('shows a done-late tick time from the server as a visible change', async () => {
    vi.mocked(recordCompletion).mockReset();
    vi.mocked(recordCompletion).mockResolvedValue({ data: { ...original, completed: true, completed_late: true, completed_at: '2026-08-05T09:00:00Z' }, error: null });
    const store = createHabitCompletionStore([original]);
    store.request(habit, day, { completed: true, late: true });
    const optimistic = store.getSnapshot();
    await settle();
    expect(store.getSnapshot()).not.toBe(optimistic);
    expect(store.getSnapshot()[0].completed_at).toBe('2026-08-05T09:00:00Z');
  });

  it('rolls back and notifies at once when the save fails', async () => {
    const failures: Array<() => void> = [];
    vi.mocked(recordCompletion).mockReset();
    vi.mocked(recordCompletion).mockImplementation(() => new Promise((resolve) => { failures.push(() => resolve({ data: null, error: new Error('offline') })); }));
    const store = createHabitCompletionStore([row]);
    store.request(count, day, { completed: false, value: 3 });
    const listener = vi.fn();
    store.subscribe(listener);
    failures[0]();
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()[0]).toBe(row);
    expect(store.status('h', day)).toMatchObject({ saving: false, desired: null, failed: { value: 3 } });
  });
});
