import { describe, expect, it } from 'vitest';
import { moveTask } from '@/lib/tasks';
import type { Task } from '@/types/database';

const task = (id: string, effort: number | null, rank: number, createdAt: string, manual = false): Task => ({ id, user_id: 'user', name: id, effort, rank, is_manually_ranked: manual, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: createdAt, updated_at: createdAt });

describe('task backlog ordering', () => {
  it('marks a manually moved task without mutating the input', () => {
    const tasks = [task('one', 1, 0, ''), task('two', 2, 1, '')];
    const moved = moveTask(tasks, 'two', 0);
    expect(moved.map(({ id }) => id)).toEqual(['two', 'one']);
    expect(moved[0].is_manually_ranked).toBe(true);
    expect(tasks[1].is_manually_ranked).toBe(false);
  });
});
