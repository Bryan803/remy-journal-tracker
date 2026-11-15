/**
 * Shared, ref-counted page scroll lock for dialogs, sheets and overlays. Layers can open and close in
 * any order (even in the same React commit): the body's original overflow is captured by the first
 * holder and restored only when the last one releases.
 */
let holders = 0;
let original = '';

/** Lock page scroll. Returns the release function; calling it more than once is a no-op. */
export function lockScroll(): () => void {
  if (holders === 0) {
    original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders === 0) document.body.style.overflow = original;
  };
}
