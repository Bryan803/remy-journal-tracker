'use client';

import { useEffect, useState } from 'react';

export interface KeyboardInset { inset: number; visibleHeight: number | null }

/** Below this, a layout/visual viewport difference is browser chrome (URL bar), not a keyboard. */
const MIN_KEYBOARD_PX = 60;
const NO_KEYBOARD: KeyboardInset = { inset: 0, visibleHeight: null };

function measure(): KeyboardInset {
  const vv = window.visualViewport;
  if (!vv) return NO_KEYBOARD;
  const raw = Math.round(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
  return { inset: raw < MIN_KEYBOARD_PX ? 0 : raw, visibleHeight: vv.height };
}

/**
 * Tracks how much of the layout viewport's bottom the on-screen keyboard covers.
 * inset = px of the layout viewport bottom covered by the keyboard (0 when closed or API missing).
 * visibleHeight = visualViewport.height, or null when the API is missing.
 * Listens to `visualViewport` only while `active`.
 */
export function useKeyboardInset(active: boolean): KeyboardInset {
  const [state, setState] = useState<KeyboardInset>(NO_KEYBOARD);

  useEffect(() => {
    if (!active) return;
    const vv = window.visualViewport;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = measure();
        setState((prev) => (prev.inset === next.inset && prev.visibleHeight === next.visibleHeight ? prev : next));
      });
    };
    schedule();
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      // A dialog that stays mounted and reopens must not render the stale inset for a frame.
      setState(NO_KEYBOARD);
    };
  }, [active]);

  return active ? state : NO_KEYBOARD;
}

/**
 * Scrolls el into the visible part of its scroll container, leaving `margin` px. No-op if already visible.
 * An element taller than the visible area (a long textarea) gets its top aligned instead of its bottom.
 */
export function revealFocused(container: HTMLElement, el: HTMLElement, margin = 16): void {
  const box = container.getBoundingClientRect();
  const target = el.getBoundingClientRect();
  const visibleTop = box.top + margin;
  const visibleBottom = box.bottom - margin;
  if (target.height > visibleBottom - visibleTop) {
    container.scrollTop += target.top - visibleTop;
    return;
  }
  const below = target.bottom - (box.bottom - margin);
  if (below > 0) {
    container.scrollTop += below;
    return;
  }
  const above = box.top + margin - target.top;
  if (above > 0) container.scrollTop -= above;
}
