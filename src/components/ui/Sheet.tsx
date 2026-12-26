'use client';

import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode, type ReactPortal, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { revealFocused, useKeyboardInset } from '@/lib/ui/keyboard-inset';
import { openLayer } from '@/lib/ui/layers';
import { lockScroll } from '@/lib/ui/scroll-lock';

export interface SheetProps {
  /** Rendered as the sheet heading and used for aria-labelledby. */
  title: string;
  /** A fuller accessible name than the visible heading (e.g. "Task: Buy milk" under a "Task" heading). */
  label?: string;
  onClose: () => void;
  /** Scrollable body. */
  children: ReactNode;
  /** Pinned below the body, above the keyboard. */
  footer?: ReactNode;
  /** Element to focus on open. Defaults to the first focusable control in the body, then the close button. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Focus target on close if the element that opened the sheet is gone. */
  fallbackFocus?: RefObject<HTMLElement | null>;
  /** Default true; false disables scrim click + Escape (the close button still works). */
  dismissible?: boolean;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// From lg the sheet is a right-hand drawer: full height, so the keyboard inset does not apply.
const DRAWER_QUERY = '(min-width: 1024px)';

function subscribeDrawer(onChange: () => void) {
  const media = window.matchMedia?.(DRAWER_QUERY);
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}
const drawerSnapshot = () => Boolean(window.matchMedia?.(DRAWER_QUERY).matches);
const serverDrawerSnapshot = () => false;

function focusables(root: HTMLElement | null) {
  return root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)) : [];
}

/**
 * The shared sheet: a bottom sheet on phones, a right-hand drawer from lg. Header, scrolling body and
 * pinned footer. Dialog semantics follow Modal (Escape, scrim click, scroll lock) plus a focus trap,
 * a focus guard and focus return. On phones it sits above the on-screen keyboard and keeps the
 * focused field in view.
 */
export function Sheet({
  title,
  label,
  onClose,
  children,
  footer,
  initialFocusRef,
  fallbackFocus,
  dismissible = true,
}: SheetProps): ReactPortal | null {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headingId = useId();

  const isDrawer = useSyncExternalStore(subscribeDrawer, drawerSnapshot, serverDrawerSnapshot);
  const { inset, visibleHeight } = useKeyboardInset(!isDrawer);
  const keyboardOpen = inset > 0;

  // Latest props for the mount-once effect below.
  const latest = useRef({ onClose, dismissible, initialFocusRef, fallbackFocus });
  useEffect(() => {
    latest.current = { onClose, dismissible, initialFocusRef, fallbackFocus };
  });

  // Escape, scroll lock, focus trap, focus guard, and focus return to whatever opened the sheet.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const home = () =>
      latest.current.initialFocusRef?.current ?? focusables(bodyRef.current)[0] ?? focusables(panelRef.current)[0] ?? null;
    // Lock first (as Modal does) so focusing the field cannot scroll the page behind the sheet.
    const unlockScroll = lockScroll();
    const layer = openLayer();
    home()?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Not ours if a dialog is layered above, or something inside (an open list or menu) handled it.
        if (!layer.isTop() || event.defaultPrevented || !latest.current.dismissible) return;
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = focusables(panelRef.current);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const onFocusIn = (event: FocusEvent) => {
      const panel = panelRef.current;
      const target = event.target as HTMLElement | null;
      if (!panel || !target) return;
      if (panel.contains(target)) {
        // Keep the newly focused field clear of the keyboard and the pinned footer.
        if (bodyRef.current?.contains(target)) revealFocused(bodyRef.current, target);
        return;
      }
      // Guard focus: a scrim click or programmatic focus must not let keyboard focus wander behind the sheet.
      if (target.closest('[role="dialog"]')) return; // Another dialog layered above owns focus.
      home()?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      layer.close();
      unlockScroll();
      const target = opener && opener !== document.body && document.contains(opener) ? opener : latest.current.fallbackFocus?.current;
      target?.focus();
    };
  }, []);

  // The keyboard opening or closing resizes the body: bring the focused field back into view.
  useEffect(() => {
    const body = bodyRef.current;
    const active = document.activeElement;
    if (body && active instanceof HTMLElement && body.contains(active)) revealFocused(body, active);
  }, [inset]);

  if (typeof document === 'undefined') return null;

  // Keyboard closed: clear the home indicator. Keyboard open: the inset has already lifted the panel.
  const bottomPad = keyboardOpen ? 'pb-3' : 'pb-[calc(1rem+env(safe-area-inset-bottom))]';

  return createPortal(
    <>
      <div
        data-testid="sheet-scrim"
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={() => dismissible && onClose()}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={label ? undefined : headingId}
        aria-label={label}
        style={isDrawer ? undefined : { bottom: inset, maxHeight: keyboardOpen && visibleHeight ? visibleHeight - 16 : undefined }}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl border-t border-[var(--border)] bg-[var(--card)] pt-2 shadow-[0_-12px_40px_rgb(0_0_0_/_0.18)] animate-rise-in md:mx-auto md:max-w-2xl md:border-x lg:inset-y-0 lg:left-auto lg:right-0 lg:mx-0 lg:max-h-none lg:w-[28rem] lg:max-w-none lg:rounded-none lg:rounded-l-3xl lg:border-l lg:border-r-0 lg:border-t-0 lg:pt-6"
      >
        <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-[var(--border)] lg:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3 lg:px-6">
          <h2 id={headingId} className="min-w-0 truncate text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {/* pt-1 keeps focus rings on the first field clear of the scroll clip. */}
        <div
          ref={bodyRef}
          data-testid="sheet-body"
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 lg:px-6 ${footer ? 'pb-4' : `${bottomPad} lg:pb-6`}`}
        >
          {children}
        </div>
        {footer && (
          <div className={`shrink-0 border-t border-[var(--border)] px-4 pt-3 lg:px-6 lg:pb-6 ${bottomPad}`}>
            {footer}
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
