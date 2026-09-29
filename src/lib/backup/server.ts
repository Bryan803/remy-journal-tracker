import { cleanRow, references, tableColumns, type BackupRow } from './schema';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Every read uses the caller's authenticated client and an explicit owner filter. */
export function backupReader(supabase: SupabaseClient, userId: string, includePrivate: boolean) {
  const cache = new Map<string, Promise<BackupRow[]>>();
  function owned(table: string): Promise<BackupRow[]> {
    if (!cache.has(table)) cache.set(table, (async () => {
      const rows: BackupRow[] = [];
      for (let offset = 0; ; offset += 1000) {
        const parent = table === 'habit_completions' ? 'habits' : table === 'journal_attachments' ? 'journal_entries' : null;
        const selection = `${tableColumns(table).join(',')}${parent ? `,${parent}!inner(user_id)` : ''}`;
        let query = supabase.from(table).select(selection);
        query = query.eq(table === 'profiles' ? 'id' : parent ? `${parent}.user_id` : 'user_id', userId);
        const { data, error } = await query.order('id').range(offset, offset + 999);
        if (error) throw new Error(`${table}: ${error.message}`);
        rows.push(...((data ?? []) as unknown as BackupRow[]).map((row) => cleanRow(table, row)));
        if (!data || data.length < 1000) return rows;
      }
    })());
    return cache.get(table)!;
  }
  const visibleCache = new Map<string, Promise<BackupRow[]>>();
  function visible(table: string): Promise<BackupRow[]> {
    if (!visibleCache.has(table)) visibleCache.set(table, (async () => {
      const rows = await owned(table);
      const refs = await Promise.all(Object.entries(references[table] ?? {}).map(async ([field, parent]) => [field, new Set((await visible(parent)).map((row) => row.id))] as const));
      return rows.filter((row) => (includePrivate || row.is_private !== true) && refs.every(([field, ids]) => row[field] == null || typeof row[field] === 'string' && ids.has(row[field])));
    })());
    return visibleCache.get(table)!;
  }
  return { owned, visible };
}
