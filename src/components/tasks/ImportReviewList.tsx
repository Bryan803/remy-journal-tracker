'use client';

import { TaskFieldsEditor, type TaskFieldsValue } from '@/components/tasks/TaskFieldsEditor';
import { Button } from '@/components/ui';

export interface ReviewItem { key: number; value: TaskFieldsValue }
export type DuplicateKind = 'existing' | 'paste' | null;

/** Flag each card: already in the backlog, or a repeat of an earlier card (case-insensitive on the trimmed name). */
export function findDuplicates(items: readonly ReviewItem[], existingNames: readonly string[]): DuplicateKind[] {
  const existing = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const seen = new Set<string>();
  return items.map((item) => {
    const name = item.value.name.trim().toLowerCase();
    if (!name) return null;
    if (existing.has(name)) return 'existing';
    if (seen.has(name)) return 'paste';
    seen.add(name);
    return null;
  });
}

/** One editable card per parsed task. Flagged duplicates stay visible but are excluded by the caller. */
export function ImportReviewList({ items, duplicates, onChange, onRemove }: { items: readonly ReviewItem[]; duplicates: readonly DuplicateKind[]; onChange: (key: number, value: TaskFieldsValue) => void; onRemove: (key: number) => void }) {
  if (items.length === 0) return <p className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">No tasks to import.</p>;
  return <ol className="space-y-3">{items.map((item, index) => {
    const duplicate = duplicates[index];
    const name = item.value.name.trim();
    return <li key={item.key}>
      <fieldset className={`min-w-0 rounded-2xl border bg-[var(--background)] p-3 ${duplicate ? 'border-[var(--warning)] opacity-80' : 'border-[var(--border)]'}`}>
        <legend className="sr-only">Import task {index + 1}</legend>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--muted-foreground)]" aria-hidden="true">{index + 1}</span>
          {duplicate && <span className="rounded-full border border-[color-mix(in_srgb,var(--warning)_30%,transparent)] bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-semibold text-[color-mix(in_srgb,var(--warning)_80%,var(--foreground))]">{duplicate === 'existing' ? 'Already in backlog' : 'Duplicate'}</span>}
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove task ${index + 1}${name ? `: ${name}` : ''}`} onClick={() => onRemove(item.key)}>Remove</Button>
        </div>
        <TaskFieldsEditor idPrefix={`import-${item.key}`} value={item.value} onChange={(value) => onChange(item.key, value)} />
      </fieldset>
    </li>;
  })}</ol>;
}
