// In-memory stand-in for the Supabase query builder, including the 1000-row response cap.
export type Row = Record<string, unknown>;
type Operation = 'select' | 'upsert' | 'update' | 'delete';

const MAX_ROWS = 1000;

export function fakeSupabase(tables: Record<string, Row[]>) {
  const failures: { table: string; operation: Operation }[] = [];
  let nextId = 0;

  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: ((row: Row) => boolean)[] = [];
    const orders: string[] = [];
    let operation: Operation = 'select';
    let payload: Row[] = [];
    let conflict: string[] = [];
    let ignoreDuplicates = false;
    let window: [number, number] | null = null;
    let single = false;

    const run = () => {
      if (failures.some((item) => item.table === table && item.operation === operation)) {
        return { data: null, error: { message: `${operation} on ${table} failed` } };
      }
      const matches = (row: Row) => filters.every((filter) => filter(row));
      if (operation === 'delete') {
        for (let index = rows.length - 1; index >= 0; index -= 1) if (matches(rows[index])) rows.splice(index, 1);
        return { data: null, error: null };
      }
      if (operation === 'update') {
        rows.filter(matches).forEach((row) => Object.assign(row, payload[0]));
        return { data: null, error: null };
      }
      if (operation === 'upsert') {
        const written: Row[] = [];
        for (const item of payload) {
          const existing = rows.find((row) => conflict.every((column) => row[column] === item[column]));
          if (existing && ignoreDuplicates) continue;
          const row = existing ? Object.assign(existing, item) : { id: `new-${(nextId += 1)}`, ...item };
          if (!existing) rows.push(row);
          written.push(row);
        }
        return { data: written.map((row) => ({ ...row })), error: null };
      }
      const found = rows.filter(matches).sort((a, b) => {
        for (const column of orders) {
          const order = String(a[column]).localeCompare(String(b[column]));
          if (order) return order;
        }
        return 0;
      });
      const [start, end] = window ?? [0, MAX_ROWS - 1];
      const data = found.slice(start, Math.min(end + 1, start + MAX_ROWS)).map((row) => ({ ...row }));
      return { data: single ? data[0] ?? null : data, error: null };
    };

    const compare = (column: string, test: (value: string) => boolean) =>
      filters.push((row) => row[column] !== null && row[column] !== undefined && test(String(row[column])));

    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query; },
      in: (column: string, values: unknown[]) => { filters.push((row) => values.includes(row[column])); return query; },
      lt: (column: string, value: string) => { compare(column, (item) => item < value); return query; },
      lte: (column: string, value: string) => { compare(column, (item) => item <= value); return query; },
      gt: (column: string, value: string) => { compare(column, (item) => item > value); return query; },
      gte: (column: string, value: string) => { compare(column, (item) => item >= value); return query; },
      or: (expression: string) => {
        const options = expression.split(',').map((part) => {
          const [column, operator, ...rest] = part.split('.');
          return (row: Row) => (operator === 'is'
            ? row[column] === null || row[column] === undefined
            : row[column] !== null && row[column] !== undefined && String(row[column]) >= rest.join('.'));
        });
        filters.push((row) => options.some((option) => option(row)));
        return query;
      },
      order: (column: string) => { orders.push(column); return query; },
      range: (start: number, end: number) => { window = [start, end]; return query; },
      maybeSingle: () => { single = true; return query; },
      single: () => { single = true; return query; },
      upsert: (value: Row | Row[], options: { onConflict: string; ignoreDuplicates?: boolean }) => {
        operation = 'upsert';
        payload = [value].flat();
        conflict = options.onConflict.split(',');
        ignoreDuplicates = Boolean(options.ignoreDuplicates);
        return query;
      },
      update: (value: Row) => { operation = 'update'; payload = [value]; return query; },
      delete: () => { operation = 'delete'; return query; },
      then: <T>(resolve: (value: ReturnType<typeof run>) => T) => Promise.resolve(run()).then(resolve),
    };
    return query;
  };

  return { from, tables, failures };
}
