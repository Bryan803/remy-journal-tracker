import { describe, expect, it, vi } from 'vitest';
import { createHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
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
