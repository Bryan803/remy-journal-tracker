/**
 * Shared, ref-counted page scroll lock for dialogs, sheets and overlays. Layers can open and close in
 * any order (even in the same React commit): the body's original styles and the page scroll offset are
 * captured by the first holder and restored only when the last one releases.
 *
 * `overflow: hidden` alone does not stop iOS Safari from scrolling the page behind a sheet (notably
 * when the keyboard opens), so the body is also pinned with `position: fixed` at the current offset.
 */
const LOCKED_PROPS = ['overflow', 'position', 'top', 'width'] as const;
type LockedProp = (typeof LOCKED_PROPS)[number];

let holders = 0;
let original: Record<LockedProp, string> = { overflow: '', position: '', top: '', width: '' };
let savedScrollY = 0;
let savedLocation = '';

// Pathname only: sheets such as the Notes sheet add and remove their own `?note=` param, and closing
// one must still restore the page offset.
const currentLocation = () => window.location.pathname;

/** Lock page scroll. Returns the release function; calling it more than once is a no-op. */
export function lockScroll(): () => void {
  if (holders === 0) {
    const style = document.body.style;
    savedScrollY = window.scrollY;
    savedLocation = currentLocation();
    original = { overflow: style.overflow, position: style.position, top: style.top, width: style.width };
    style.overflow = 'hidden';
    style.position = 'fixed';
    style.top = `-${savedScrollY}px`;
    style.width = '100%';
  }
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders > 0) return;
    const style = document.body.style;
    for (const prop of LOCKED_PROPS) style[prop] = original[prop];
    // A dialog left open across a route change (e.g. delete then router.replace) must not scroll the new page.
    if (currentLocation() !== savedLocation) return;
    // `instant` overrides the global `scroll-behavior: smooth`, so the page does not visibly glide back.
    window.scrollTo({ top: savedScrollY, left: 0, behavior: 'instant' });
  };
}
