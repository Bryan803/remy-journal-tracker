import type { TaskHistory } from '@/types/database';
import { assertDateKey } from '@/lib/calendar-date';

export function parseTaskHistory(text: string): TaskHistory[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || rows.length > 2000) throw new Error('Expected an array of at most 2000 history entries.');
  return rows.map((row, index) => {
    const fail = (field: string): never => { throw new Error(`Entry ${index + 1}: invalid ${field}.`); };
    if (!row || typeof row !== 'object') fail('entry');
    if (typeof row.id !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(row.id)) fail('id');
    if (!['backlog', 'day_task'].includes(row.source)) fail('source');
    if (!['deleted', 'moved'].includes(row.action)) fail('action');
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 200) fail('name');
    if (!row.snapshot || typeof row.snapshot !== 'object' || Array.isArray(row.snapshot)) fail('snapshot');
    if (typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at))) fail('created_at');
    for (const key of ['original_date', 'moved_to_date']) if (row[key] != null) { try { assertDateKey(row[key]); } catch { fail(key); } }
    if (row.source === 'day_task') {
      const task = row.snapshot.task;
      if (!task || !['yes_no', 'time', 'track'].includes(task.type)) fail('snapshot.task.type');
      try { assertDateKey(task.task_date); } catch { fail('snapshot.task.task_date'); }
      if (task.type === 'track' && (typeof task.target_value !== 'number' || !Number.isFinite(task.target_value) || task.target_value <= 0)) fail('snapshot.task.target_value');
    }
    // user_id is ignored by the import RPC; every inserted row belongs to the caller.
    return { ...row, user_id: '' } as TaskHistory;
  });
}
