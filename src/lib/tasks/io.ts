/**
 * Backlog import/export text formats (Task 23).
 *
 * Shared, pure parse/serialize used by the client (preview) and the server (import validation).
 * Supported formats:
 * - `txt`: one task per line. Blank lines skipped. Effort is read from the text after the LAST `|`
 *   when it is an integer 1–5; otherwise the whole line is the name and effort is unset. A name that itself
 *   ends in `| 3` is written with one more `|` after it.
 * - `md`: like txt, but list markers `- [ ]`, `- [x]`, `-`, `*` (with optional leading whitespace)
 *   are stripped first.
 * - `auto`: detects one of the above (see `detectTaskListFormat`).
 * - `csv`: optional header (columns name,effort,priority,due_date,tags in any order; tags `;`-joined); comma-separated with standard double-quote quoting
 *   (`""` escapes a quote inside a quoted field, which may span lines). Text that a spreadsheet would run as
 *   a formula is written with a leading `'`, removed again on import.
 *
 * Names are trimmed; names longer than 200 chars are reported as errors (not imported).
 * Items are de-duplicated case-insensitively on the trimmed name (first occurrence wins).
 */

import { guardFormula, unguardFormula } from '@/lib/csv';
import { normalizeTags } from './fields';

export type TaskListFormat = 'auto' | 'txt' | 'md' | 'csv';

export type TaskPriority = 'low' | 'normal' | 'high';

interface ParsedTaskItem {
  name: string;
  effort: number | null;
  due_date?: string | null;
  tags?: string[];
  priority?: TaskPriority;
  /** Serialization only: markdown writes `- [x]` for done tasks. */
  completed?: boolean;
}

interface ParsedTaskList {
  items: ParsedTaskItem[];
  errors: string[];
}

const MAX_NAME_LENGTH = 200;

function parseEffort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[1-5]$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** A name ending in "| 3", with or without further pipes: one more "|" keeps it from being read as an effort. */
const EFFORT_LIKE_END = /\|\s*[1-5][\s|]*$/;

function joinNameEffort({ name: raw, effort }: ParsedTaskItem): string {
  const name = raw.replace(/\s*[\r\n]+\s*/g, ' '); // One task is one line.
  if (effort) return `${name} | ${effort}`;
  return EFFORT_LIKE_END.test(name) ? `${name} |` : name;
}

/** Split "name | 3" on the LAST pipe; the trailing part is effort only if it's an integer 1–5. */
function splitNameEffort(line: string): { name: string; effort: number | null } {
  const pipe = line.lastIndexOf('|');
  if (pipe === -1) return { name: line.trim(), effort: null };
  if (!line.slice(pipe + 1).trim() && EFFORT_LIKE_END.test(line.slice(0, pipe))) return { name: line.slice(0, pipe).trim(), effort: null };
  const effort = parseEffort(line.slice(pipe + 1));
  if (effort === null) return { name: line.trim(), effort: null };
  return { name: line.slice(0, pipe).trim(), effort };
}

function stripMarkdownMarker(line: string): string {
  // Remove a leading list marker: "- [ ] ", "- [x] ", "- ", "* ", "+ ", "1. " (case-insensitive checkbox).
  return line.replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/, '');
}

const MD_MARKER = /^\s*(?:[-*+]\s+|\d+[.)]\s+)/;

/** Guess the format of pasted text: md (list markers), csv (name header or equal comma columns), else txt. */
export function detectTaskListFormat(text: string): 'txt' | 'md' | 'csv' {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.some((line) => MD_MARKER.test(line))) return 'md';
  if (lines.length === 0) return 'txt';
  const rows = parseCsv(text);
  const first = rows[0]?.fields ?? [];
  if (first.length >= 2 && first.some((field) => field.trim().toLowerCase() === 'name')) return 'csv';
  if (rows.length >= 2) {
    const count = first.length;
    if (count >= 2 && rows.every((row) => row.fields.length === count)) return 'csv';
  }
  return 'txt';
}

const CSV_COLUMNS = ['name', 'effort', 'priority', 'due_date', 'tags'] as const;
const PRIORITIES: readonly string[] = ['low', 'normal', 'high'];

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

interface CsvRow { fields: string[]; line: number; unclosed?: true }

/**
 * Splits CSV into its non-blank rows, honouring double-quote quoting: a quoted cell may hold commas, line
 * breaks and "" escapes. A quote that never closes gives an `unclosed` row for its first line only.
 */
function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let line = 1;
  let at = 0;
  while (at < text.length) {
    const start = at;
    const fields: string[] = [];
    let current = '';
    let inQuotes = false;
    for (; at < text.length; at += 1) {
      const char = text[at];
      if (inQuotes) {
        if (char !== '"') current += char;
        else if (text[at + 1] === '"') { current += '"'; at += 1; }
        else inQuotes = false;
      } else if (char === '"' && !current.trim()) {
        inQuotes = true;
      } else if (char === ',') {
        fields.push(current);
        current = '';
      } else if (char === '\n' || (char === '\r' && text[at + 1] === '\n')) break;
      else current += char;
    }
    if (inQuotes) {
      const end = text.indexOf('\n', start);
      at = end === -1 ? text.length : end;
      rows.push({ fields: [], line, unclosed: true });
    } else {
      fields.push(current);
      if (text[at] === '\r') at += 1;
      if (fields.length > 1 || current.trim()) rows.push({ fields, line });
    }
    at += 1;
    line += text.slice(start, at).split('\n').length - 1;
  }
  return rows;
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function parseTaskList(text: string, requestedFormat: TaskListFormat): ParsedTaskList {
  const format = requestedFormat === 'auto' ? detectTaskListFormat(text) : requestedFormat;
  const errors: string[] = [];
  const items: ParsedTaskItem[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  const push = (name: string, effort: number | null, lineNumber: number, extra: Partial<ParsedTaskItem> = {}) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_NAME_LENGTH) {
      errors.push(`Line ${lineNumber}: task name exceeds ${MAX_NAME_LENGTH} characters.`);
      return;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return; // dedupe case-insensitively, first wins
    seen.add(key);
    items.push({ name: trimmed, effort, ...extra });
  };

  if (format === 'csv') {
    let columns: string[] | null = null;
    let started = false;
    parseCsv(text).forEach(({ fields, line: lineNumber, unclosed }) => {
      if (unclosed) { errors.push(`Line ${lineNumber}: a quote (") is opened but never closed.`); return; }
      if (!started) {
        started = true;
        const lowered = fields.map((field) => field.trim().toLowerCase());
        if (lowered.includes('name')) { columns = lowered; return; }
      }
      const cols = columns ?? ['name', 'effort'];
      const get = (column: string) => {
        const at = cols.indexOf(column);
        return at === -1 ? '' : (fields[at] ?? '').trim();
      };
      const extra: Partial<ParsedTaskItem> = {};
      const priority = get('priority').toLowerCase();
      if (priority) {
        if (!PRIORITIES.includes(priority)) { errors.push(`Line ${lineNumber}: invalid priority "${priority}".`); return; }
        extra.priority = priority as TaskPriority;
      }
      const due = get('due_date');
      if (due) {
        if (!isValidDate(due)) { errors.push(`Line ${lineNumber}: invalid due date "${due}" (expected YYYY-MM-DD).`); return; }
        extra.due_date = due;
      }
      // Same rule as the server (lowercase, dedupe, cap, <= 32 chars): a bad tag is a row error, not a failed import.
      let tags: string[];
      try { tags = normalizeTags(unguardFormula(get('tags')).split(';')); } catch (error) { errors.push(`Line ${lineNumber}: ${(error as Error).message}`); return; }
      if (tags.length > 0) extra.tags = tags;
      push(unguardFormula(get('name')), parseEffort(get('effort')), lineNumber, extra);
    });
    return { items, errors };
  }

  lines.forEach((rawLine, index) => {
    const line = format === 'md' ? stripMarkdownMarker(rawLine) : rawLine;
    if (!line.trim()) return;
    const { name, effort } = splitNameEffort(line);
    push(name, effort, index + 1);
  });
  return { items, errors };
}

export function serializeTaskList(tasks: readonly ParsedTaskItem[], format: TaskListFormat): string {
  if (format === 'csv') {
    const rows = [
      CSV_COLUMNS.join(','),
      ...tasks.map((task) => [
        csvField(guardFormula(task.name)),
        task.effort ?? '',
        task.priority ?? '',
        task.due_date ?? '',
        csvField(guardFormula((task.tags ?? []).join(';'))),
      ].join(',')),
    ];
    return rows.join('\n');
  }
  if (format === 'md') {
    return tasks.map((task) => `- [${task.completed ? 'x' : ' '}] ${joinNameEffort(task)}`).join('\n');
  }
  return tasks.map(joinNameEffort).join('\n');
}
