import { describe, expect, it } from 'vitest';
import { moveTask, suggestTaskOrder } from '@/lib/tasks';
import type { Task } from '@/types/database';

const task = (id: string, effort: number | null, rank: number, createdAt: string, manual = false): Task => ({ id, user_id: 'user', name: id, effort, rank, is_manually_ranked: manual, due_date: null, tags: [], priority: 'normal', created_at: createdAt, updated_at: createdAt });

describe('task backlog ordering', () => {
  it('sorts unpinned tasks by effort then age while preserving manual slots', () => {
    const tasks = [
      task('new-hard', 5, 0, '2026-09-03T00:00:00Z'),
      task('manual', null, 1, '2026-09-01T00:00:00Z', true),
      task('new-easy', 1, 2, '2026-09-04T00:00:00Z'),
      task('old-easy', 1, 3, '2026-09-02T00:00:00Z'),
    ];
    expect(suggestTaskOrder(tasks).map(({ id }) => id)).toEqual(['old-easy', 'manual', 'new-easy', 'new-hard']);
  });

  it('marks a manually moved task without mutating the input', () => {
    const tasks = [task('one', 1, 0, ''), task('two', 2, 1, '')];
    const moved = moveTask(tasks, 'two', 0);
    expect(moved.map(({ id }) => id)).toEqual(['two', 'one']);
    expect(moved[0].is_manually_ranked).toBe(true);
    expect(tasks[1].is_manually_ranked).toBe(false);
  });
});
