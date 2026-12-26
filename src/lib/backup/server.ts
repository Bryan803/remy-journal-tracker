import { cleanRow, references, tableColumns, type BackupRow } from './schema';
import { selectAllPages } from '@/lib/supabase/paging';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Every read uses the caller's authenticated client and an explicit owner filter.
 * Passing `values` limits a read to rows whose `column` is one of them (at most one chunk's worth).
 */
export function backupReader(supabase: SupabaseClient, userId: string, includePrivate: boolean) {
  const cache = new Map<string, Promise<BackupRow[]>>();
  async function read(table: string, values?: string[], column = 'id'): Promise<BackupRow[]> {
    const parent = table === 'habit_completions' ? 'habits' : table === 'journal_attachments' ? 'journal_entries' : null;
    const selection = `${tableColumns(table).join(',')}${parent ? `,${parent}!inner(user_id)` : ''}`;
    const { data, error } = await selectAllPages<BackupRow>((from, to) => {
      let query = supabase.from(table).select(selection).eq(table === 'profiles' ? 'id' : parent ? `${parent}.user_id` : 'user_id', userId);
      if (values) query = query.in(column, values);
      return query.order('id').range(from, to) as unknown as PromiseLike<{ data: BackupRow[] | null; error: { message: string } | null }>;
    });
    if (error) throw new Error(`${table}: ${error.message}`);
    return data.map((row) => cleanRow(table, row));
  }
  function owned(table: string, values?: unknown[], column?: string): Promise<BackupRow[]> {
    if (values) {
      const wanted = [...new Set(values.filter((value): value is string => typeof value === 'string'))];
      return wanted.length ? read(table, wanted, column) : Promise.resolve([]);
    }
    if (!cache.has(table)) cache.set(table, read(table));
    return cache.get(table)!;
  }
  const visibleCache = new Map<string, Promise<BackupRow[]>>();
  async function readVisible(table: string, ids?: unknown[]): Promise<BackupRow[]> {
    const rows = await owned(table, ids);
    const refs = await Promise.all(Object.entries(references[table] ?? {}).map(async ([field, parent]) => [field, new Set((await visible(parent, ids && rows.map((row) => row[field]))).map((row) => row.id))] as const));
    return rows.filter((row) => (includePrivate || row.is_private !== true) && refs.every(([field, parents]) => row[field] == null || typeof row[field] === 'string' && parents.has(row[field])));
  }
  function visible(table: string, ids?: unknown[]): Promise<BackupRow[]> {
    if (ids) return readVisible(table, ids);
    if (!visibleCache.has(table)) visibleCache.set(table, readVisible(table));
    return visibleCache.get(table)!;
  }
  return { owned, visible };
}
