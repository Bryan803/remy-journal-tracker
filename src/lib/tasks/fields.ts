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
