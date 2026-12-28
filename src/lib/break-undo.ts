import { addCalendarDays } from '@/lib/calendar-date';
import { planMarkDay, planUnmarkDay, validateBreakDay, validateBreakInput, type BreakRecord } from '@/lib/breaks';

export interface BreakDaySnapshot {
  day: string;
  before: BreakRecord[];
  after: BreakRecord[];
}

export const breakRows = (rows: readonly BreakRecord[]): BreakRecord[] => rows.map(({ id, start_date, end_date, label }) => ({ id, start_date, end_date, label }));
export const sameBreakRows = (a: readonly BreakRecord[], b: readonly BreakRecord[]) =>
  JSON.stringify(breakRows(a).sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify(breakRows(b).sort((x, y) => x.id.localeCompare(y.id)));

/** Accept only a local neighbourhood and a possible single-day operation. */
export function validateBreakSnapshot(input: unknown): BreakDaySnapshot {
  const invalid = () => new Error('Invalid break Undo snapshot.');
  if (!input || typeof input !== 'object') throw invalid();
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => !['day', 'before', 'after'].includes(key))) throw invalid();
  if (typeof value.day !== 'string') throw invalid();
  const day = validateBreakDay(value.day);
  const parseRows = (inputRows: unknown): BreakRecord[] => {
    if (!Array.isArray(inputRows)) throw invalid();
    const rows = inputRows.map((item: unknown) => {
      if (!item || typeof item !== 'object') throw invalid();
      const row = item as Record<string, unknown>;
      if (Object.keys(row).some((key) => !['id', 'start_date', 'end_date', 'label'].includes(key)) ||
        typeof row.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id) ||
        typeof row.start_date !== 'string' || typeof row.end_date !== 'string' ||
        !(row.label === null || typeof row.label === 'string')) throw invalid();
      const valid = validateBreakInput({ startDate: row.start_date, endDate: row.end_date, label: row.label });
      if (valid.label !== row.label || valid.start_date > addCalendarDays(day, 1) || valid.end_date < addCalendarDays(day, -1)) throw invalid();
      return { id: row.id, ...valid };
    });
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw invalid();
    return rows;
  };
  const before = parseRows(value.before);
  const after = parseRows(value.after);
  const possible = [planMarkDay, planUnmarkDay].some((planner) => {
    const rows = breakRows(before);
    const plan = planner(rows, day);
    const inserted = after.filter((row) => !before.some((old) => old.id === row.id));
    let index = 0;
    for (const op of plan.ops) {
      if (op.type === 'insert') {
        if (!inserted[index]) return false;
        rows.push({ id: inserted[index++].id, ...op.values });
      } else {
        const at = rows.findIndex((row) => row.id === op.id);
        if (op.type === 'delete') rows.splice(at, 1);
        else rows[at] = { id: op.id, ...op.values };
      }
    }
    return sameBreakRows(rows, after);
  });
  if (!possible) throw invalid();
  return { day, before, after };
}
