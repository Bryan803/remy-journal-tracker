const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const firstFocusable = (element: Element | null): HTMLElement | null => element?.querySelector<HTMLElement>(FOCUSABLE) ?? null;

/**
 * Call just before a row is taken off the page. When keyboard focus is inside `row`, it moves to the
 * first control of the next row (for task rows, the tick), else of the previous row, else to
 * `fallback`; so focus never drops to the page body. Does nothing when focus is elsewhere, so a
 * pointer user working in another part of the page keeps their place.
 */
export function moveFocusOffRow(row: Element | null | undefined, fallback?: () => HTMLElement | null | undefined): void {
  if (typeof document === 'undefined' || !row || !row.contains(document.activeElement)) return;
  for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
    const target = firstFocusable(next);
    if (target) { target.focus(); return; }
  }
  for (let previous = row.previousElementSibling; previous; previous = previous.previousElementSibling) {
    const target = firstFocusable(previous);
    if (target) { target.focus(); return; }
  }
  fallback?.()?.focus();
}

/** The row (marked `data-row-id`) that holds keyboard focus, if it is the one with this id. */
export function focusedRow(id: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-row-id]');
  return row && row.dataset.rowId === id ? row : null;
}
