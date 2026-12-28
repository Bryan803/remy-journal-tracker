import { LineCounter, parseDocument, stringify } from 'yaml';
import { scheduleSupportsCarryOver } from '@/lib/habits/carry-over';
import { validateWorkingHours } from '@/lib/planner/working-hours';
import { scheduleConfigProblem } from '@/lib/habits/schedule-rules';
import type { ScheduleType } from '@/types/database';

// Table order is also import order: parents before children.
export const backupTables = {
  settings: ['profiles'], categories: ['categories'], habits: ['habits'],
  habit_completions: ['habit_completions'],
  // backlog (tasks, task_items) precedes day_tasks so day_tasks.source_task_id can point at imported tasks.
  backlog: ['tasks', 'task_items'],
  day_tasks: ['day_tasks', 'day_task_assignment_events', 'day_task_states'],
  task_history: ['task_history'], notes: ['notes'],
  journal: ['journal_entries', 'journal_attachments'],
  planner: ['planner_calendars', 'planner_events', 'planner_event_exceptions', 'planner_blocks', 'planner_block_exceptions', 'planner_log_templates', 'planner_log_weekday_defaults', 'planner_day_logs'],
  quotes: ['quotes'], journal_templates: ['journal_templates'], breaks: ['user_breaks'],
} as const;
export type BackupSection = keyof typeof backupTables;
export const backupSections = Object.keys(backupTables) as BackupSection[];
export type BackupRow = { id: string; [field: string]: unknown };
export interface Backup { version: 1; exported_at: string; app: 're;my'; sections: Partial<Record<BackupSection, Record<string, BackupRow[]>>> }

const common = 'id user_id created_at updated_at';
const columns: Record<string, string> = {
  profiles: 'id display_name avatar_url timezone calendar_failure_threshold planner_work_start planner_work_end planner_auto_resolve created_at updated_at',
  categories: 'id user_id name color created_at',
  habits: `${common} category_id name description type target_value target_unit increment_step target_time tracker_positive_label tracker_negative_label tracker_mode schedule_type schedule_config is_active is_private allow_over_target carry_over`,
  habit_completions: 'id habit_id completed_date completed value input_text input_image_url created_at submitted_at completed_at completed_time tracker_response note completed_late',
  day_tasks: `${common} name task_date type target_value target_unit current_value completed_time submitted_at completed_at source_task_id`,
  day_task_assignment_events: 'id user_id task_id assigned_date effective_at created_at',
  day_task_states: `${common} task_id state_date current_value completed_time submitted_at completed_at note`,
  tasks: `${common} name effort rank is_manually_ranked due_date tags priority note completed_at`,
  task_items: `${common} task_id name is_done position`,
  task_history: 'id user_id source action name snapshot original_date moved_to_date created_at',
  notes: `${common} title body type reminder_at is_pinned is_completed is_dismissed is_private`,
  journal_entries: `${common} entry_date content_markdown is_private`,
  journal_attachments: 'id entry_id type url caption position created_at original_filename entry_date mime_type file_size_bytes',
  planner_calendars: `${common} name color_token position is_default is_visible is_private`,
  planner_events: `${common} calendar_id title is_all_day start_date start_time duration_minutes all_day_duration_days location notes recurrence recurrence_until reminder_offsets`,
  planner_event_exceptions: `${common} event_id original_date is_cancelled override_data moved_date`,
  planner_blocks: `${common} source_type task_id habit_id start_date start_time duration_minutes reminder_offsets quota_weekdays is_enabled is_all_day is_one_off`,
  planner_block_exceptions: `${common} block_id original_date is_skipped moved_date start_time duration_minutes keep_in_place`,
  planner_log_templates: `${common} name fields`,
  planner_log_weekday_defaults: `${common} weekday template_id`,
  planner_day_logs: `${common} log_date template_id template_name template_snapshot values is_private`,
  quotes: `${common} excerpt author source is_enabled`,
  journal_templates: `${common} name description content is_favorite is_default`,
  user_breaks: `${common} start_date end_date label`,
};
export function tableColumns(table: string) { return columns[table].split(' '); }
export function cleanRow(table: string, row: BackupRow): BackupRow {
  return Object.fromEntries(tableColumns(table).filter((key) => key in row).map((key) => [key, row[key]])) as BackupRow;
}
export const references: Record<string, Record<string, string>> = {
  habits: { category_id: 'categories' }, habit_completions: { habit_id: 'habits' },
  day_tasks: { source_task_id: 'tasks' }, task_items: { task_id: 'tasks' },
  day_task_states: { task_id: 'day_tasks' }, day_task_assignment_events: { task_id: 'day_tasks' },
  journal_attachments: { entry_id: 'journal_entries' }, planner_events: { calendar_id: 'planner_calendars' },
  planner_event_exceptions: { event_id: 'planner_events' }, planner_blocks: { task_id: 'day_tasks', habit_id: 'habits' },
  planner_block_exceptions: { block_id: 'planner_blocks' }, planner_log_weekday_defaults: { template_id: 'planner_log_templates' },
  planner_day_logs: { template_id: 'planner_log_templates' },
};
/** Columns added after backups first shipped: optional in a file, written as these defaults when absent or null. */
const importDefaults: Record<string, Record<string, unknown>> = {
  habits: { carry_over: false },
  habit_completions: { completed_late: false },
  planner_blocks: { is_all_day: false, is_one_off: false },
  planner_block_exceptions: { keep_in_place: false },
};
/** Optional columns old exports never had: dropped when absent or null, so a Replace keeps the live value. */
const keepWhenMissing: Record<string, string[]> = { habits: ['allow_over_target'], profiles: ['planner_work_start', 'planner_work_end', 'planner_auto_resolve'] };
export function withImportDefaults(table: string, row: BackupRow): BackupRow {
  const copy = { ...row };
  for (const [field, value] of Object.entries(importDefaults[table] ?? {})) if (copy[field] == null) copy[field] = value;
  for (const field of keepWhenMissing[table] ?? []) if (copy[field] == null) delete copy[field];
  // The working window is one unit (the database checks end > start): a half-present pair keeps the live window.
  if (table === 'profiles' && (copy.planner_work_start == null || copy.planner_work_end == null)) { delete copy.planner_work_start; delete copy.planner_work_end; }
  // Same rule as saving a habit: carry-over only applies to specific_days and every_x_days.
  if (table === 'habits' && !scheduleSupportsCarryOver(copy.schedule_type as ScheduleType)) copy.carry_over = false;
  return copy;
}
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const booleans = new Set('completed tracker_response allow_over_target carry_over completed_late planner_auto_resolve keep_in_place'.split(' '));
const numeric = new Set('target_value increment_step value current_value effort rank position duration_minutes all_day_duration_days weekday file_size_bytes calendar_failure_threshold'.split(' '));
const json = new Set('tags schedule_config snapshot recurrence override_data reminder_offsets quota_weekdays fields template_snapshot values'.split(' '));
const enums: Record<string, Record<string, string[]>> = {
  habits: { type: ['yes_no', 'tracker', 'count', 'timed', 'time', 'input'], schedule_type: ['daily', 'specific_days', 'times_per_week', 'every_x_days'], tracker_mode: ['choice', 'number'] },
  tasks: { priority: ['low', 'normal', 'high'] }, day_tasks: { type: ['time', 'track', 'yes_no'] }, notes: { type: ['regular', 'reminder'] },
  journal_attachments: { type: ['image', 'link'] }, task_history: { source: ['backlog', 'day_task'], action: ['deleted', 'moved'] },
  planner_blocks: { source_type: ['task', 'habit'] }, planner_calendars: { color_token: ['sage', 'forest', 'sky', 'blue', 'violet', 'rose', 'amber', 'clay'] },
};
const required: Record<string, string> = {
  profiles: 'timezone', categories: 'name color', habits: 'name type schedule_type schedule_config', habit_completions: 'habit_id completed_date completed',
  day_tasks: 'name task_date type', day_task_states: 'task_id state_date', day_task_assignment_events: 'task_id assigned_date effective_at',
  tasks: 'name rank', task_items: 'task_id name', task_history: 'name source action snapshot', notes: 'title body type', journal_entries: 'entry_date', journal_attachments: 'entry_id type url position',
  planner_calendars: 'name color_token', planner_events: 'calendar_id title start_date is_all_day', planner_event_exceptions: 'event_id original_date',
  planner_blocks: 'source_type start_date start_time duration_minutes', planner_block_exceptions: 'block_id original_date',
  planner_log_templates: 'name fields', planner_log_weekday_defaults: 'weekday template_id', planner_day_logs: 'log_date template_name template_snapshot values',
  quotes: 'excerpt', journal_templates: 'name content', user_breaks: 'start_date end_date',
};
function object(value: unknown): value is BackupRow { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function safeJson(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => safeJson(item, depth + 1));
  return object(value) && Object.entries(value).every(([key, item]) => !['__proto__', 'constructor', 'prototype'].includes(key) && safeJson(item, depth + 1));
}
type Fail = (path: (string | number)[], message: string) => never;
const failAtPath: Fail = (path, message) => { throw new Error(`${path.join('.')}: ${message}`); };
/** Import paths only: a download must keep working for an account that already holds an odd schedule. */
export function checkSchedules(backup: Backup, fail: Fail = failAtPath): Backup {
  for (const [section, tables] of Object.entries(backup.sections)) {
    (tables.habits ?? []).forEach((row, index) => {
      const problem = scheduleConfigProblem(row.schedule_type as ScheduleType, row.schedule_config);
      if (problem) fail(['sections', section, 'habits', index, 'schedule_config'], problem);
    });
  }
  return backup;
}
export function validateBackup(value: unknown, fail: Fail = failAtPath): Backup {
  if (!object(value)) return fail([], 'Expected a backup object');
  if (value.version !== 1) fail(['version'], 'Expected version 1');
  if (value.app !== 're;my') fail(['app'], 'Expected re;my');
  if (typeof value.exported_at !== 'string' || !Number.isFinite(Date.parse(value.exported_at))) fail(['exported_at'], 'Expected an ISO timestamp');
  if (!object(value.sections)) fail(['sections'], 'Expected sections');
  for (const [section, tables] of Object.entries(value.sections)) {
    if (!backupSections.includes(section as BackupSection)) fail(['sections', section], 'Unknown section');
    if (!object(tables)) fail(['sections', section], 'Expected tables');
    for (const [table, rows] of Object.entries(tables)) {
      const path = ['sections', section, table];
      if (!(backupTables[section as BackupSection] as readonly string[]).includes(table)) fail(path, 'Unknown table');
      if (!Array.isArray(rows) || rows.length > 100000) fail(path, 'Expected at most 100000 rows');
      const ids = new Set<string>();
      rows.forEach((row: unknown, index: number) => {
        const at = [...path, index];
        if (!object(row)) fail(at, 'Expected a row');
        for (const field of ['id', ...required[table].split(' ')]) if (row[field] == null) fail([...at, field], 'Required field');
        if (ids.has(row.id)) fail([...at, 'id'], 'Duplicate id');
        ids.add(row.id);
        if (table === 'profiles') {
          // Postgres exports time as HH:MM:SS; the window rules are the same ones the settings form uses.
          const [start, end] = [row.planner_work_start, row.planner_work_end].map((time) => (typeof time === 'string' && /^\d{2}:\d{2}:00$/.test(time) ? time.slice(0, 5) : time));
          if (start != null && end != null) { const problem = validateWorkingHours(start, end); if (problem) fail([...at, 'planner_work_start'], problem); }
          else for (const [field, time] of [['planner_work_start', start], ['planner_work_end', end]] as const) { const problem = time == null ? null : validateWorkingHours(time, time); if (problem && problem !== 'End must be after start.') fail([...at, field], problem); }
        }
        for (const [field, item] of Object.entries(row)) {
          const where = [...at, field];
          if (!tableColumns(table).includes(field)) fail(where, 'Unknown field');
          if (item === null) continue;
          if (field === 'id' || field.endsWith('_id')) { if (typeof item !== 'string' || !uuid.test(item)) fail(where, 'Expected UUID'); }
          else if (field.startsWith('is_') || booleans.has(field)) { if (typeof item !== 'boolean') fail(where, 'Expected boolean'); }
          else if (numeric.has(field)) { if (typeof item !== 'number' || !Number.isFinite(item)) fail(where, 'Expected finite number'); }
          else if (json.has(field)) { if (!safeJson(item) || (['tags', 'reminder_offsets', 'quota_weekdays', 'fields', 'template_snapshot'].includes(field) ? !Array.isArray(item) : !object(item))) fail(where, 'Expected valid JSON data'); }
          else if (typeof item !== 'string' || item.length > 300000) fail(where, 'Expected text (maximum 300000 characters)');
          if (typeof item === 'string' && field.endsWith('_date')) {
            const date = new Date(`${item}T00:00:00Z`);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(item) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== item) fail(where, 'Expected a valid YYYY-MM-DD date');
          }
          if (typeof item === 'string' && (field.endsWith('_at') || field === 'effective_at') && !Number.isFinite(Date.parse(item))) fail(where, 'Expected timestamp');
          if (enums[table]?.[field] && (typeof item !== 'string' || !enums[table][field].includes(item))) fail(where, `Expected ${enums[table][field].join(', ')}`);
          if (field === 'timezone') { try { if (typeof item !== 'string') throw new Error(); new Intl.DateTimeFormat('en', { timeZone: item }); } catch { fail(where, 'Unknown timezone'); } }
        }
      });
    }
  }
  return value as unknown as Backup;
}
/** `ownData` reads this account's own download back: the limits for untrusted files do not apply. */
export function parseBackup(source: string, ownData = false): Backup {
  if (!ownData && new TextEncoder().encode(source).length > 20 * 1024 * 1024) throw new Error('Backup exceeds 20 MB');
  const lines = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lines, uniqueKeys: true });
  if (doc.errors.length) throw new Error(doc.errors[0].message);
  const fail: Fail = (path, message) => {
    const node = doc.getIn(path, true) as { range?: number[] } | undefined;
    const line = lines.linePos(node?.range?.[0] ?? 0).line;
    throw new Error(`Line ${line}, ${path.join('.') || 'backup'}: ${message}`);
  };
  const backup = validateBackup(doc.toJS({ maxAliasCount: 20 }), fail);
  return ownData ? backup : checkSchedules(backup, fail);
}
export function stringifyBackup(backup: Backup): string { return stringify(validateBackup(backup), { lineWidth: 0 }); }

// Leave headroom below Next's default 1 MB multipart action limit.
export function chunkRows(rows: BackupRow[], maxBytes = 400000): BackupRow[][] {
  const chunks: BackupRow[][] = []; let chunk: BackupRow[] = []; let bytes = 2;
  for (const row of rows) {
    const size = new TextEncoder().encode(JSON.stringify(row)).length + 1;
    if (size > maxBytes) throw new Error(`Row ${row.id} exceeds the import chunk limit`);
    if (bytes + size > maxBytes || chunk.length >= 100) { chunks.push(chunk); chunk = []; bytes = 2; }
    chunk.push(row); bytes += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}
