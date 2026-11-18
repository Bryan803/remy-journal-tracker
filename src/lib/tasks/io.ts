/**
 * Backlog import/export text formats (Task 23).
 *
 * Shared, pure parse/serialize used by the client (preview) and the server (import validation).
 * Supported formats:
 * - `txt`: one task per line. Blank lines skipped. Effort is read from the text after the LAST `|`
 *   when it is an integer 1–5; otherwise the whole line is the name and effort is unset.
 * - `md`: like txt, but list markers `- [ ]`, `- [x]`, `-`, `*` (with optional leading whitespace)
 *   are stripped first.
 * - `auto`: detects one of the above (see `detectTaskListFormat`).
 * - `csv`: optional header (columns name,effort,priority,due_date,tags in any order; tags `;`-joined); comma-separated with standard double-quote quoting
 *   (`""` escapes a quote inside a quoted field).
 *
 * Names are trimmed; names longer than 200 chars are reported as errors (not imported).
 * Items are de-duplicated case-insensitively on the trimmed name (first occurrence wins).
 */

import { normalizeTags } from './fields';

export type TaskListFormat = 'auto' | 'txt' | 'md' | 'csv';

export type TaskPriority = 'low' | 'normal' | 'high';

export interface ParsedTaskItem {
  name: string;
  effort: number | null;
  due_date?: string | null;
  tags?: string[];
  priority?: TaskPriority;
  /** Serialization only: markdown writes `- [x]` for done tasks. */
  completed?: boolean;
}

export interface ParsedTaskList {
  items: ParsedTaskItem[];
  errors: string[];
}

const MAX_NAME_LENGTH = 200;

function parseEffort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[1-5]$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** Split "name | 3" on the LAST pipe; the trailing part is effort only if it's an integer 1–5. */
function splitNameEffort(line: string): { name: string; effort: number | null } {
  const pipe = line.lastIndexOf('|');
  if (pipe === -1) return { name: line.trim(), effort: null };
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
  const first = parseCsvLine(lines[0]);
  if (first.length >= 2 && first.some((field) => field.trim().toLowerCase() === 'name')) return 'csv';
  if (lines.length >= 2) {
    const count = first.length;
    if (count >= 2 && lines.every((line) => parseCsvLine(line).length === count)) return 'csv';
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

/** Parse one CSV line into fields, honouring double-quote quoting with "" escapes. */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') { current += '"'; i += 1; }
        else inQuotes = false;
      } else current += char;
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else current += char;
  }
  fields.push(current);
  return fields;
}

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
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
    lines.forEach((rawLine, index) => {
      if (!rawLine.trim()) return;
      const fields = parseCsvLine(rawLine);
      const lineNumber = index + 1;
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
      try { tags = normalizeTags(get('tags').split(';')); } catch (error) { errors.push(`Line ${lineNumber}: ${(error as Error).message}`); return; }
      if (tags.length > 0) extra.tags = tags;
      push(get('name'), parseEffort(get('effort')), lineNumber, extra);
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
        csvField(task.name),
        task.effort ?? '',
        task.priority ?? '',
        task.due_date ?? '',
        csvField((task.tags ?? []).join(';')),
      ].join(',')),
    ];
    return rows.join('\n');
  }
  if (format === 'md') {
    return tasks.map((task) => `- [${task.completed ? 'x' : ' '}] ${task.name}${task.effort ? ` | ${task.effort}` : ''}`).join('\n');
  }
  return tasks.map((task) => `${task.name}${task.effort ? ` | ${task.effort}` : ''}`).join('\n');
}
