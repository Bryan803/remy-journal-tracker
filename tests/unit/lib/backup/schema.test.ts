import { expect, it } from 'vitest';
import { backupSections, backupTables, chunkRows, parseBackup, stringifyBackup, type Backup } from '@/lib/backup/schema';

const id = '00000000-0000-4000-8000-000000000001';
const date = '2026-09-30';
const fixtures: Record<string, Record<string, unknown>> = {
  profiles: { timezone: 'Asia/Jakarta' }, categories: { name: 'Life', color: '#fff' },
  habits: { name: 'Read', type: 'count', schedule_type: 'daily', schedule_config: {}, category_id: id },
  habit_completions: { habit_id: id, completed_date: date, completed: true, value: 1.5 },
  day_tasks: { name: 'Read', task_date: date, type: 'track', target_value: 3.5 },
  day_task_states: { task_id: id, state_date: date, current_value: 1.5, note: 'A note\nWith lines' },
  day_task_assignment_events: { task_id: id, assigned_date: date, effective_at: `${date}T00:00:00Z` },
  tasks: { name: 'Read', rank: 1, effort: 3 }, task_history: { name: 'Read', source: 'backlog', action: 'deleted', snapshot: { effort: 3 } },
  notes: { title: 'Note', body: 'Two\nLines', type: 'regular', is_private: true }, journal_entries: { entry_date: date, content_markdown: '# Journal\n\nHello' },
  journal_attachments: { entry_id: id, type: 'image', url: `${id}/${date}/image.jpg`, position: 0, original_filename: 'été.jpg', entry_date: date, mime_type: 'image/jpeg', file_size_bytes: 50 },
  planner_calendars: { name: 'Life', color_token: 'sage' }, planner_events: { calendar_id: id, title: 'Read', start_date: date, is_all_day: true, recurrence: { frequency: 'WEEKLY' } },
  planner_event_exceptions: { event_id: id, original_date: date, is_cancelled: true }, planner_blocks: { source_type: 'habit', habit_id: id, start_date: date, start_time: '10:00', duration_minutes: 30 },
  planner_block_exceptions: { block_id: id, original_date: date, is_skipped: true }, planner_log_templates: { name: 'Daily', fields: [] },
  planner_log_weekday_defaults: { weekday: 1, template_id: id }, planner_day_logs: { log_date: date, template_name: 'Daily', template_snapshot: [], values: {} },
  quotes: { excerpt: 'Keep going\nKeep reading', author: 'Someone' }, journal_templates: { name: 'Daily', content: '## How was today?\n' },
  user_breaks: { start_date: date, end_date: '2026-10-02', label: 'Trip with friends' },
};

it.each(backupSections)('round-trips the %s section', (section) => {
  const backup: Backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { [section]: Object.fromEntries(backupTables[section].map((table) => [table, [{ id, ...fixtures[table] }]])) } };
  expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
});
it('preserves IDs and long Markdown as block scalars', () => {
  const backup: Backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { journal: { journal_entries: [{ id: '00000000-0000-4000-8000-000000000001', entry_date: '2026-09-30', content_markdown: '# Hello\n\nLong journal\n' }] } } };
  const yaml = stringifyBackup(backup);
  expect(yaml).toContain('content_markdown: |');
  expect(parseBackup(yaml)).toEqual(backup);
  expect(() => parseBackup(yaml.replace('2026-09-30', '2026-02-30'))).toThrow(/Line \d+, sections.journal.journal_entries.0.entry_date/);
});
it('rejects unsafe fields, malformed documents and oversized individual rows', () => {
  expect(() => parseBackup('version: 1\napp: nope\nexported_at: today\nsections: {}')).toThrow('Line 2, app');
  expect(() => parseBackup('sections: [')).toThrow();
  expect(() => chunkRows([{ id: '1', content: 'long text' }], 10)).toThrow('chunk limit');
  expect(chunkRows([{ id: '1' }, { id: '2' }], 20)).toHaveLength(2);
});
it('includes break days in the breaks section and validates their dates', () => {
  expect(backupTables.breaks).toEqual(['user_breaks']);
  const row = { id, start_date: date, end_date: '2026-02-30' };
  const backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { breaks: { user_breaks: [row] } } } as unknown as Backup;
  expect(() => stringifyBackup(backup)).toThrow(/end_date/);
  expect(() => stringifyBackup({ ...backup, sections: { breaks: { user_breaks: [{ id, end_date: date }] } } } as unknown as Backup)).toThrow(/start_date/);
});
