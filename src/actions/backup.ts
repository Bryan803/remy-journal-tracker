'use server';

import { requireClaimsClient } from '@/lib/auth/server-client';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { backupReader } from '@/lib/backup/server';
import { backupSections, backupTables, stringifyBackup, type Backup, type BackupSection } from '@/lib/backup/schema';
import { validateBackup, checkSchedules, tableColumns, references, withImportDefaults, type BackupRow } from '@/lib/backup/schema';
import { parseTaskHistory } from '@/lib/tasks/history';
import { revalidatePath } from 'next/cache';

export async function buildBackup(options: { sections: BackupSection[]; includePrivate: boolean }): Promise<{ data: string | null; error: string | null }> {
  try {
    if (!Array.isArray(options.sections) || !options.sections.length || options.sections.some((section) => !backupSections.includes(section))) throw new Error('Choose valid backup sections');
    const { supabase, userId } = await requireClaimsClient();
    const reader = backupReader(supabase, userId, options.includePrivate === true && await isPrivacyUnlocked());
    const backup: Backup = { version: 1, exported_at: new Date().toISOString(), app: 're;my', sections: {} };
    for (const section of backupSections.filter((section) => options.sections.includes(section))) {
      backup.sections[section] = Object.fromEntries(await Promise.all(backupTables[section].map(async (table) => [table, await reader.visible(table)])));
    }
    return { data: stringifyBackup(backup), error: null };
  } catch (error) { return { data: null, error: error instanceof Error ? error.message : 'Backup failed' }; }
}

export async function importBackupChunk(input: { section: BackupSection; table: string; rows: BackupRow[]; mode: 'merge' | 'replace'; confirmation?: string }): Promise<{ imported: number; skipped: number; error: string | null }> {
  try {
    if (!backupSections.includes(input.section) || !(backupTables[input.section] as readonly string[]).includes(input.table)) throw new Error('Unknown section/table');
    if (!['merge', 'replace'].includes(input.mode)) throw new Error('Unknown import mode');
    if (input.mode === 'replace' && input.confirmation !== input.section) throw new Error(`Type ${input.section} to confirm Replace`);
    if (!Array.isArray(input.rows) || input.rows.length > 100 || new TextEncoder().encode(JSON.stringify(input.rows)).length > 400000) throw new Error('Import chunk is too large');
    checkSchedules(validateBackup({ version: 1, app: 're;my', exported_at: new Date().toISOString(), sections: { [input.section]: { [input.table]: input.rows } } }));
    const { supabase: client, userId } = await requireClaimsClient();
    const supabase: any = client;
    const unlocked = await isPrivacyUnlocked();
    const reader = backupReader(supabase, userId, unlocked);
    // Every read is limited to the ids this chunk touches.
    const chunkIds = input.rows.map((row) => row.id);
    const owned = new Set((await reader.owned(input.table, chunkIds)).map((row) => row.id));
    const visible = new Set((await reader.visible(input.table, chunkIds)).map((row) => row.id));
    const parents = await Promise.all(Object.entries(references[input.table] ?? {}).map(async ([field, table]) => [field, new Set((await reader.visible(table, input.rows.map((row) => row[field]))).map((row) => row.id))] as const));
    let source = input.rows;
    // Links to rows absent from the file/account are dropped rather than failing the import.
    if (input.table === 'day_tasks') {
      const links = input.rows.map((row) => row.source_task_id);
      const tasks = new Set((await reader.owned('tasks', links)).map((row) => row.id));
      const taken = new Set((await reader.owned('day_tasks', links, 'source_task_id')).filter((row) => !chunkIds.includes(row.id)).map((row) => row.source_task_id));
      source = input.rows.map((row) => {
        const link = row.source_task_id;
        if (link == null) return row;
        if (typeof link === 'string' && tasks.has(link) && !taken.has(link)) { taken.add(link); return row; }
        return { ...row, source_task_id: null };
      });
    }
    let missingItems = 0;
    if (input.table === 'task_items') {
      const tasks = new Set((await reader.owned('tasks', input.rows.map((row) => row.task_id))).map((row) => row.id));
      source = input.rows.filter((row) => typeof row.task_id === 'string' && tasks.has(row.task_id));
      missingItems = input.rows.length - source.length;
    }
    let rows = source.map((row) => {
      if (!unlocked && (row.is_private === true || owned.has(row.id) && !visible.has(row.id))) throw new Error('Unlock Private before importing private items');
      for (const [field, ids] of parents) if (row[field] != null && (typeof row[field] !== 'string' || !ids.has(row[field]))) throw new Error(`${input.table}.${field}: parent is missing, private or not yours. Import its section first.`);
      if (input.table === 'journal_attachments' && row.type === 'image') {
        const url = typeof row.url === 'string' ? row.url : '';
        const path = url.startsWith('http') ? (() => { try { return decodeURIComponent(new URL(url).pathname.split('/journal-images/')[1] ?? ''); } catch { return ''; } })() : url;
        if (!path.startsWith(`${userId}/`) || path.split('/').some((part: string) => part === '..')) throw new Error('Image path must belong to your account');
      }
      const copy = withImportDefaults(input.table, row);
      if (input.table === 'profiles') copy.id = userId;
      else if (tableColumns(input.table).includes('user_id')) copy.user_id = userId;
      return copy;
    });
    if (input.table === 'task_history') rows = parseTaskHistory(JSON.stringify(rows)).map((row) => ({ ...row, user_id: userId }));
    const skipped = missingItems + (input.mode === 'merge' ? rows.filter((row) => owned.has(row.id)).length : 0);
    if (input.mode === 'merge') rows = rows.filter((row) => !owned.has(row.id));
    if (!rows.length) return { imported: 0, skipped, error: null };
    // A trigger clears the old default when one is written, and one statement cannot write a row twice: the default goes last.
    rows.sort((a, b) => Number(a.is_default === true) - Number(b.is_default === true));
    const result = input.table === 'task_history'
      ? await supabase.rpc(input.mode === 'replace' ? 'replace_task_history' : 'import_task_history', { p_rows: rows })
      : await (input.mode === 'merge' ? supabase.from(input.table).insert(rows) : supabase.from(input.table).upsert(rows, { onConflict: 'id' }));
    if (result.error) throw new Error(`${input.table}: ${result.error.message}`);
    revalidatePath('/', 'layout');
    return { imported: input.table === 'task_history' ? result.data : rows.length, skipped, error: null };
  } catch (error) { return { imported: 0, skipped: 0, error: error instanceof Error ? error.message : 'Import failed' }; }
}

/** Called only after a section's writes succeed. IDs come from the pre-import backup,
 * so rows added in another tab during the restore are never removed. */
export async function removeReplacedBackupRows(input: { section: BackupSection; table: string; ids: string[]; confirmation: string }): Promise<{ removed: number; error: string | null }> {
  try {
    if (!backupSections.includes(input.section) || !(backupTables[input.section] as readonly string[]).includes(input.table) || input.confirmation !== input.section) throw new Error('Confirm a valid Replace section');
    if (!Array.isArray(input.ids) || input.ids.length > 100 || input.ids.some((id) => typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id))) throw new Error('Invalid removal IDs');
    if (input.table === 'profiles') return { removed: 0, error: null };
    const { supabase: client, userId } = await requireClaimsClient();
    const supabase: any = client;
    const reader = backupReader(supabase, userId, await isPrivacyUnlocked());
    const visible = new Set((await reader.visible(input.table, input.ids)).map((row) => row.id));
    if (input.ids.some((id) => !visible.has(id))) throw new Error('Cannot remove missing, private or unowned rows');
    if (!input.ids.length) return { removed: 0, error: null };
    // Never silently cascade into an unselected section or a locked private row.
    for (const [child, refs] of Object.entries(references)) {
      const fields = Object.entries(refs).filter(([, parent]) => parent === input.table).map(([field]) => field);
      for (const field of fields) if ((await reader.owned(child, input.ids, field)).some((row) => typeof row[field] === 'string' && input.ids.includes(row[field]))) throw new Error(`${input.table}: still referenced by ${child}. Replace/remove dependent rows first.`);
    }
    let query = supabase.from(input.table).delete().in('id', input.ids);
    if (tableColumns(input.table).includes('user_id')) query = query.eq('user_id', userId);
    const result = await query;
    if (result.error) throw new Error(`${input.table}: ${result.error.message}`);
    revalidatePath('/', 'layout');
    return { removed: input.ids.length, error: null };
  } catch (error) { return { removed: 0, error: error instanceof Error ? error.message : 'Replace cleanup failed' }; }
}
