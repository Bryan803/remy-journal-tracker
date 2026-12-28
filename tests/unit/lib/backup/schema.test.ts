import { describe, expect, it } from 'vitest';
import { backupSections, backupTables, chunkRows, tableColumns, parseBackup, stringifyBackup, withImportDefaults, type Backup } from '@/lib/backup/schema';

const id = '00000000-0000-4000-8000-000000000001';
const date = '2026-09-30';
const fixtures: Record<string, Record<string, unknown>> = {
  profiles: { timezone: 'Asia/Jakarta' }, categories: { name: 'Life', color: '#fff' },
  habits: { name: 'Read', type: 'count', schedule_type: 'specific_days', schedule_config: { days: [1] }, category_id: id, allow_over_target: true, carry_over: true },
  habit_completions: { habit_id: id, completed_date: date, completed: true, value: 1.5, completed_late: true },
  day_tasks: { name: 'Read', task_date: date, type: 'track', target_value: 3.5, source_task_id: id },
  day_task_states: { task_id: id, state_date: date, current_value: 1.5, note: 'A note\nWith lines' },
  day_task_assignment_events: { task_id: id, assigned_date: date, effective_at: `${date}T00:00:00Z` },
  tasks: { name: 'Read', rank: -1, effort: 3, due_date: date, tags: ['a', 'b'], priority: 'high', note: 'N', completed_at: `${date}T00:00:00Z` }, task_items: { task_id: id, name: 'Step', is_done: true, position: 0 }, task_history: { name: 'Read', source: 'backlog', action: 'deleted', snapshot: { effort: 3 } },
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

it('orders tasks before day_tasks before task_items-dependent tables and includes new columns', () => {
  const sections = backupSections as string[];
  expect(backupTables.backlog).toEqual(['tasks', 'task_items']);
  expect(sections.indexOf('backlog')).toBeLessThan(sections.indexOf('day_tasks'));
  expect(tableColumns('tasks')).toEqual(expect.arrayContaining(['due_date', 'tags', 'priority', 'note', 'completed_at']));
  expect(tableColumns('day_tasks')).toContain('source_task_id');
  expect(tableColumns('task_items')).toEqual(expect.arrayContaining(['task_id', 'name', 'is_done', 'position']));
});
it('still validates a backup in the old shape (no new fields, no task_items)', () => {
  const backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { backlog: { tasks: [{ id, name: 'Old', rank: 1, effort: 2 }] }, day_tasks: { day_tasks: [{ id, name: 'D', task_date: date, type: 'yes_no' }] } } } as unknown as Backup;
  expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
});
it('rejects malformed tags and priority', () => {
  const mk = (extra: object) => ({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { backlog: { tasks: [{ id, name: 'T', rank: 1, ...extra }] } } }) as unknown as Backup;
  expect(() => stringifyBackup(mk({ tags: 'x' }))).toThrow(/tags/);
  expect(() => stringifyBackup(mk({ priority: 'urgent' }))).toThrow(/priority/);
});

describe('habit carry-over fields', () => {
  it('exports and round-trips carry_over, allow_over_target and completed_late', () => {
    expect(tableColumns('habits')).toEqual(expect.arrayContaining(['carry_over', 'allow_over_target']));
    expect(tableColumns('habit_completions')).toContain('completed_late');
    const backup: Backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: {
      habits: { habits: [{ id, name: 'Gym', type: 'yes_no', schedule_type: 'every_x_days', schedule_config: { interval: 2, start_date: date }, carry_over: true, allow_over_target: false }] },
      habit_completions: { habit_completions: [{ id, habit_id: id, completed_date: date, completed: true, completed_late: true }] },
    } };
    const parsed = parseBackup(stringifyBackup(backup));
    expect(parsed).toEqual(backup);
    expect(parsed.sections.habits!.habits[0]).toMatchObject({ carry_over: true, allow_over_target: false });
    expect(parsed.sections.habit_completions!.habit_completions[0].completed_late).toBe(true);
  });
  it('accepts an old backup without the fields and imports them as false', () => {
    const habit = { id, name: 'Old', type: 'yes_no', schedule_type: 'daily', schedule_config: {} };
    const completion = { id, habit_id: id, completed_date: date, completed: true };
    const backup = { version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { habits: { habits: [habit] }, habit_completions: { habit_completions: [completion] } } } as unknown as Backup;
    expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
    expect(withImportDefaults('habits', habit)).toEqual({ ...habit, carry_over: false });
    expect(withImportDefaults('habit_completions', { ...completion, completed_late: null })).toEqual({ ...completion, completed_late: false });
    // allow_over_target was never exported before: absent or null leaves the live column alone.
    expect(withImportDefaults('habits', { ...habit, allow_over_target: null })).not.toHaveProperty('allow_over_target');
    expect(withImportDefaults('habits', { ...habit, allow_over_target: true })).toMatchObject({ allow_over_target: true });
    expect(withImportDefaults('notes', { id })).toEqual({ id });
  });
  it('applies the carry-over schedule rule on import', () => {
    const row = (schedule_type: string) => ({ id, name: 'H', type: 'yes_no', schedule_type, schedule_config: {}, carry_over: true });
    expect(withImportDefaults('habits', row('specific_days')).carry_over).toBe(true);
    expect(withImportDefaults('habits', row('every_x_days')).carry_over).toBe(true);
    expect(withImportDefaults('habits', row('daily')).carry_over).toBe(false);
    expect(withImportDefaults('habits', row('times_per_week')).carry_over).toBe(false);
  });
  it('rejects non-boolean flag values', () => {
    const mk = (extra: object) => ({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { habits: { habits: [{ id, name: 'H', type: 'yes_no', schedule_type: 'daily', schedule_config: {}, ...extra }] } } }) as unknown as Backup;
    expect(() => stringifyBackup(mk({ carry_over: 'yes' }))).toThrow(/carry_over: Expected boolean/);
    expect(() => stringifyBackup(mk({ allow_over_target: 1 }))).toThrow(/allow_over_target: Expected boolean/);
  });
});

describe('planner settings', () => {
  const backupOf = (section: 'settings' | 'planner', table: string, row: object) => ({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { [section]: { [table]: [{ id, ...row }] } } }) as unknown as Backup;
  const profile = (extra: object) => backupOf('settings', 'profiles', { timezone: 'Asia/Jakarta', ...extra });
  it('exports the working hours, auto-resolve and keep_in_place columns', () => {
    expect(tableColumns('profiles')).toEqual(expect.arrayContaining(['planner_work_start', 'planner_work_end', 'planner_auto_resolve']));
    expect(tableColumns('planner_block_exceptions')).toContain('keep_in_place');
  });
  it('round-trips valid values, including Postgres HH:MM:SS times', () => {
    const backup = profile({ planner_work_start: '08:30:00', planner_work_end: '23:55', planner_auto_resolve: true });
    expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
    const exception = backupOf('planner', 'planner_block_exceptions', { block_id: id, original_date: date, keep_in_place: true });
    expect(parseBackup(stringifyBackup(exception))).toEqual(exception);
  });
  it('accepts an old backup and keeps the live values for missing columns', () => {
    expect(() => stringifyBackup(profile({}))).not.toThrow();
    const row = { id, timezone: 'Asia/Jakarta' };
    expect(withImportDefaults('profiles', row)).toEqual(row);
    expect(withImportDefaults('profiles', { ...row, planner_work_start: null, planner_work_end: null, planner_auto_resolve: null })).toEqual(row);
    // A lone start or end would break the end-after-start check against the live value, so both are kept live.
    expect(withImportDefaults('profiles', { ...row, planner_work_start: '09:00', planner_auto_resolve: true })).toEqual({ ...row, planner_auto_resolve: true });
    expect(withImportDefaults('profiles', { ...row, planner_work_start: '09:00', planner_work_end: '17:00' })).toMatchObject({ planner_work_start: '09:00', planner_work_end: '17:00' });
  });
  it('defaults keep_in_place to false for old planner exceptions', () => {
    const row = { id, block_id: id, original_date: date };
    expect(withImportDefaults('planner_block_exceptions', row)).toEqual({ ...row, keep_in_place: false });
    expect(withImportDefaults('planner_block_exceptions', { ...row, keep_in_place: true }).keep_in_place).toBe(true);
    expect(() => stringifyBackup(backupOf('planner', 'planner_block_exceptions', { ...row, keep_in_place: 'yes' }))).toThrow(/keep_in_place: Expected boolean/);
  });
  it('rejects invalid times and flags like other invalid fields', () => {
    const bad = (extra: object) => () => stringifyBackup(profile(extra));
    expect(bad({ planner_work_start: '7am', planner_work_end: '22:00' })).toThrow(/Enter a valid time/);
    expect(bad({ planner_work_start: '07:03', planner_work_end: '22:00' })).toThrow(/5-minute steps/);
    expect(bad({ planner_work_start: '09:00', planner_work_end: '09:00' })).toThrow(/End must be after start/);
    expect(bad({ planner_work_start: '09:00', planner_work_end: '24:00' })).toThrow(/Enter a valid time/);
    expect(bad({ planner_work_start: '07:00', planner_work_end: '23:59' })).toThrow(/5-minute steps/);
    expect(bad({ planner_work_start: '07:00:30', planner_work_end: '22:00' })).toThrow(/Enter a valid time/);
    expect(bad({ planner_work_end: '25:00' })).toThrow(/Enter a valid time/);
    expect(bad({ planner_work_start: '07:03' })).toThrow(/5-minute steps/);
    expect(bad({ planner_work_start: '07:00' })).not.toThrow();
    expect(bad({ planner_auto_resolve: 'yes' })).toThrow(/planner_auto_resolve: Expected boolean/);
  });
});

describe('planner block flags', () => {
  const backupOf = (extra: object): Backup => ({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { planner: { planner_blocks: [{ id, ...fixtures.planner_blocks, ...extra }] } } });
  it('includes both columns and round-trips their values', () => {
    expect(tableColumns('planner_blocks')).toEqual(expect.arrayContaining(['is_all_day', 'is_one_off']));
    const backup = backupOf({ start_time: '00:00:00', duration_minutes: 1440, is_all_day: true, is_one_off: true });
    expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
  });
  it('accepts old backups and defaults absent or null flags to false', () => {
    const backup = backupOf({});
    expect(parseBackup(stringifyBackup(backup))).toEqual(backup);
    const row = backup.sections.planner!.planner_blocks[0];
    expect(withImportDefaults('planner_blocks', row)).toEqual({ ...row, is_all_day: false, is_one_off: false });
    expect(withImportDefaults('planner_blocks', { ...row, is_all_day: null, is_one_off: null })).toEqual({ ...row, is_all_day: false, is_one_off: false });
  });
  it.each(['is_all_day', 'is_one_off'])('rejects a non-boolean %s', (field) => {
    expect(() => stringifyBackup(backupOf({ [field]: 'yes' }))).toThrow(`${field}: Expected boolean`);
  });
});

describe('habit schedules from a file', () => {
  const mk = (schedule_type: string, schedule_config: object) => ({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { habits: { habits: [{ id, name: 'H', type: 'yes_no', schedule_type, schedule_config }] } } }) as unknown as Backup;
  it.each([
    ['specific_days', { days: 42 }],
    ['every_x_days', { interval: 1, start_date: 'not-a-date' }],
    ['times_per_week', { times: 0 }],
  ])('refuses an unusable %s schedule on import but still downloads it', (type, config) => {
    const yaml = stringifyBackup(mk(type, config));
    expect(() => parseBackup(yaml)).toThrow(/Line \d+, sections.habits.habits.0.schedule_config/);
  });
  it('accepts an empty days list', () => {
    expect(() => parseBackup(stringifyBackup(mk('specific_days', { days: [] })))).not.toThrow();
  });
});
