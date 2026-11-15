// PostgREST caps each response (Supabase default max_rows = 1000). Keep PAGE_SIZE equal to the project's max_rows.
export const PAGE_SIZE = 1000;

export type PagedResult<T> = { data: T[]; error: null } | { data: null; error: { message: string } };

/**
 * Reads every page of a bounded query (`page` must apply a deterministic order on unique keys and `.range(from, to)`).
 * Returns the first page error instead of partial rows, so callers never judge on truncated data.
 */
export async function selectAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<PagedResult<T>> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}
