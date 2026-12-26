import { backupSections, backupTables, references, type Backup, type BackupRow, type BackupSection } from './schema';

// The unique constraints of each table besides id. user_id is left out: every row belongs to the same account.
const uniqueKeys: Record<string, string[]> = {
  profiles: [], categories: ['name'], habit_completions: ['habit_id', 'completed_date'],
  day_tasks: ['source_task_id'], day_task_states: ['task_id', 'state_date'], journal_entries: ['entry_date'],
  planner_calendars: ['name'], planner_event_exceptions: ['event_id', 'original_date'], planner_block_exceptions: ['block_id', 'original_date'],
  planner_log_templates: ['name'], planner_log_weekday_defaults: ['weekday'], planner_day_logs: ['log_date'],
};
// Unique on lower(name) in the database.
const ignoresCase = new Set(['planner_calendars', 'planner_log_templates']);

function keyOf(table: string, row: BackupRow): string | null {
  const values = uniqueKeys[table]?.map((field) => (ignoresCase.has(table) ? String(row[field]).toLowerCase() : row[field]));
  return values && values.every((value) => value != null) ? JSON.stringify(values) : null;
}

/** Whether restoring this file can collide with rows the account already has under other ids. */
export function needsExistingRows(backup: Backup): boolean {
  return Object.values(backup.sections).some((tables) => Object.entries(tables).some(([table, rows]) => table in uniqueKeys && rows.length > 0));
}

/**
 * A copy of `incoming` in which a row that `current` already holds under another id takes that id, references included.
 * When the file has a row with that id too, Merge leaves the first one out. Replace throws whenever a name would have
 * to move from one row to another: writing that would fail halfway.
 */
export function matchExistingIds(incoming: Backup, current: Backup, replacing: readonly BackupSection[]): Backup {
  const renamed = new Map<string, Map<unknown, string>>();
  const sections: Backup['sections'] = {};
  // Section and table order puts parents first, so a child's key is built from the parent's final id.
  for (const section of backupSections) {
    if (!incoming.sections[section]) continue;
    const isReplaced = replacing.includes(section);
    const tables: Record<string, BackupRow[]> = sections[section] = {};
    for (const table of backupTables[section]) {
      const rows = incoming.sections[section][table];
      if (!rows) continue;
      const existing = current.sections[section]?.[table] ?? [];
      const existingIds = new Set(existing.map((row) => row.id));
      const holders = new Map(existing.map((row) => [keyOf(table, row), row.id]));
      const taken = new Set(rows.map((row) => row.id));
      const ids = new Map<unknown, string>();
      renamed.set(table, ids);
      tables[table] = rows.flatMap((source) => {
        const row = { ...source };
        for (const [field, parent] of Object.entries(references[table] ?? {})) {
          const id = renamed.get(parent)?.get(row[field]);
          if (id) row[field] = id;
        }
        const key = keyOf(table, row);
        const id = key === null ? undefined : holders.get(key);
        const exists = existingIds.has(row.id);
        if (!id || id === row.id) return [row];
        // Merging keeps an old day task apart from its list task's current one: its old states could reopen that.
        // Replacing one that exists only drops its link, see importBackupChunk.
        if (table === 'day_tasks' && (!isReplaced || exists)) return [row];
        if (isReplaced && (exists || taken.has(id))) {
          throw new Error(`${table}: “${uniqueKeys[table].map((field) => row[field]).join(', ')}” now belongs to another row in your account. Rename or delete that one first; nothing was imported.`);
        }
        if (exists) return [row];
        ids.set(row.id, id);
        if (taken.has(id)) return [];
        taken.add(id);
        return [{ ...row, id }];
      });
    }
  }
  return { ...incoming, sections };
}
