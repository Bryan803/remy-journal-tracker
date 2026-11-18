export const TASK_PRIORITIES = ['low', 'normal', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 32;

/** Trim, lowercase, drop empties, dedupe (first occurrence wins) and cap at 10. Throws on a tag over 32 chars. */
export function normalizeTags(raw: string[] | string): string[] {
  const parts = typeof raw === 'string' ? raw.split(/[,;]/) : raw;
  const tags: string[] = [];
  for (const part of parts) {
    const tag = String(part).trim().toLowerCase();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) throw new Error(`Tags must be ${MAX_TAG_LENGTH} characters or fewer.`);
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, MAX_TAGS);
}

export const TASK_NAME_MAX = 200;
export const TASK_NOTE_MAX = 2000;
export const TASK_ITEM_NAME_MAX = 200;
export const MAX_BATCH_TASKS = 500;

/** Trims and validates a task or sub-item name (1-200 chars). Throws on failure. */
export function cleanName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || name.length > TASK_NAME_MAX) throw new Error('Names must be between 1 and 200 characters.');
  return name;
}

/** Trims a note; empty/nullish becomes null. Throws over 2000 chars. */
export function cleanNote(raw: unknown): string | null {
  if (raw == null) return null;
  const note = String(raw).trim();
  if (!note) return null;
  if (note.length > TASK_NOTE_MAX) throw new Error(`Notes must be ${TASK_NOTE_MAX} characters or fewer.`);
  return note;
}
