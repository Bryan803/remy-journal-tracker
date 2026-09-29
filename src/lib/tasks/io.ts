/**
 * Backlog import/export text formats (Task 23).
 *
 * Shared, pure parse/serialize used by the client (preview) and the server (import validation).
 * Supported formats:
 * - `txt`: one task per line. Blank lines skipped. Effort is read from the text after the LAST `|`
 *   when it is an integer 1–5; otherwise the whole line is the name and effort is unset.
 * - `md`: like txt, but list markers `- [ ]`, `- [x]`, `-`, `*` (with optional leading whitespace)
 *   are stripped first.
 * - `csv`: optional `name,effort` header; comma-separated with standard double-quote quoting
 *   (`""` escapes a quote inside a quoted field).
 *
 * Names are trimmed; names longer than 200 chars are reported as errors (not imported).
 * Items are de-duplicated case-insensitively on the trimmed name (first occurrence wins).
 */

export type TaskListFormat = 'txt' | 'md' | 'csv';

export interface ParsedTaskItem {
  name: string;
  effort: number | null;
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
  // Remove a leading list marker: "- [ ] ", "- [x] ", "- ", "* " (case-insensitive checkbox).
  return line.replace(/^\s*(?:[-*]\s+\[[ xX]\]\s+|[-*]\s+)/, '');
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

export function parseTaskList(text: string, format: TaskListFormat): ParsedTaskList {
  const errors: string[] = [];
  const items: ParsedTaskItem[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  const push = (name: string, effort: number | null, lineNumber: number) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_NAME_LENGTH) {
      errors.push(`Line ${lineNumber}: task name exceeds ${MAX_NAME_LENGTH} characters.`);
      return;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return; // dedupe case-insensitively, first wins
    seen.add(key);
    items.push({ name: trimmed, effort });
  };

  if (format === 'csv') {
    let started = false;
    lines.forEach((rawLine, index) => {
      if (!rawLine.trim()) return;
      const fields = parseCsvLine(rawLine);
      const name = (fields[0] ?? '').trim();
      const effortRaw = fields[1] ?? '';
      // Skip an optional header row (name,effort) once, at the first non-blank line.
      if (!started && name.toLowerCase() === 'name' && effortRaw.trim().toLowerCase() === 'effort') { started = true; return; }
      started = true;
      push(name, parseEffort(effortRaw), index + 1);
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
    const rows = ['name,effort', ...tasks.map((task) => `${csvField(task.name)},${task.effort ?? ''}`)];
    return rows.join('\n');
  }
  if (format === 'md') {
    return tasks.map((task) => `- [ ] ${task.name}${task.effort ? ` | ${task.effort}` : ''}`).join('\n');
  }
  return tasks.map((task) => `${task.name}${task.effort ? ` | ${task.effort}` : ''}`).join('\n');
}
