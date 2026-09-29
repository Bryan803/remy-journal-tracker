import { expect, it } from 'vitest';
import { parseTaskHistory } from '@/lib/tasks/history';
const row = { id: '00000000-0000-4000-8000-000000000001', user_id: 'other', source: 'backlog', action: 'deleted', name: 'Task', snapshot: { effort: 2 }, created_at: '2026-09-30T00:00:00Z', original_date: null, moved_to_date: null };
it('round trips history and ignores imported owners', () => { expect(parseTaskHistory(JSON.stringify([row]))).toEqual([{ ...row, user_id: '' }]); });
it('rejects corrupt fields and invalid task definitions before restoring', () => {
  expect(() => parseTaskHistory(JSON.stringify([{ ...row, action: 'completed' }]))).toThrow('Entry 1: invalid action');
  expect(() => parseTaskHistory(JSON.stringify([{ ...row, source: 'day_task' }]))).toThrow('snapshot.task.type');
  expect(() => parseTaskHistory('{}')).toThrow('array');
});
