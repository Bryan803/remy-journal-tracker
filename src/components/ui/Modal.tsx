'use client';

import { Fragment, ReactNode, RefObject, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { revealFocused, useKeyboardInset } from '@/lib/ui/keyboard-inset';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Element to focus on open. Defaults to the first focusable control in the body, then the close button. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** id of the element that describes the dialog (aria-describedby). */
  describedById?: string;
}

const sizeStyles = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open dialogs, innermost last: Escape and the Tab trap only act for the topmost one.
const openStack: symbol[] = [];

const activeElement = () => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));

function focusables(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  size = 'md',
  initialFocusRef,
  describedById,
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  // The opener is captured while rendering the open, before commit: a child's autoFocus moves focus
  // during commit, so an effect would see the child instead of the control that opened the dialog.
  const [opener, setOpener] = useState<HTMLElement | null>(() => (isOpen ? activeElement() : null));
  const [openedFor, setOpenedFor] = useState(isOpen);
  if (openedFor !== isOpen) {
    setOpenedFor(isOpen);
    setOpener(isOpen ? activeElement() : null);
  }

  // Runs once per open: shared scroll lock (ref-counted, so layered dialogs can close in any order),
  // initial focus, Escape + Tab trap for the topmost dialog, and focus return to the opener.
  useEffect(() => {
    if (!isOpen) return;
    const token = Symbol('modal');
    openStack.push(token);
    const unlockScroll = lockScroll();

    const dialog = dialogRef.current;
    const target = initialFocusRef?.current
      ?? (bodyRef.current ? focusables(bodyRef.current)[0] : undefined)
      ?? (dialog ? focusables(dialog)[0] : undefined)
      ?? dialog;
    target?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = focusables(dialogRef.current);
      if (items.length === 0) { e.preventDefault(); dialogRef.current.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && dialogRef.current.contains(active);
      if (!inside || active === document.body) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = openStack.indexOf(token);
      if (index >= 0) openStack.splice(index, 1);
      unlockScroll();
      if (opener && opener !== document.body && document.contains(opener)) opener.focus();
    };
    // initialFocusRef and opener are read once at open time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const { inset, visibleHeight } = useKeyboardInset(isOpen);
  const keyboardOpen = inset > 0 && visibleHeight !== null;

  // The keyboard shrinks the panel's max-height; keep the focused field in view as it changes.
  useEffect(() => {
    const dialog = dialogRef.current;
    const active = activeElement();
    if (!keyboardOpen || !dialog || !active || !dialog.contains(active) || active === dialog) return;
    revealFocused(dialog, active);
  }, [keyboardOpen, inset, visibleHeight]);

  if (!isOpen) return null;

  const modalContent = (
    <Fragment>
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        className="fixed inset-0 z-50 flex items-end justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-center"
        // Bottom-aligned while the keyboard is up: sm:items-center could push the panel top off screen.
        style={keyboardOpen ? { paddingBottom: `calc(1rem + ${inset}px)`, alignItems: 'flex-end' } : undefined}
      >
        <div
          className={`
            w-full ${sizeStyles[size]} focus:outline-none
            border border-[var(--border)] bg-[var(--card)]
            max-h-[calc(100dvh-2rem)] overflow-y-auto
            rounded-3xl shadow-[0_24px_70px_rgb(28_41_33_/_0.3)]
            transform transition-all
          `}
          style={keyboardOpen ? { maxHeight: `${Math.max(0, visibleHeight - 32)}px` } : undefined}
          onFocus={(e) => {
            const dialog = dialogRef.current;
            if (dialog && e.target !== dialog) revealFocused(dialog, e.target as HTMLElement);
          }}
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-describedby={describedById}
          onClick={(e) => e.stopPropagation()}
        >
          {title && (
            <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
              <h2
                id={titleId}
                className="font-sans-ui text-lg font-semibold text-[var(--foreground)]"
              >
                {title}
              </h2>
              <button
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                aria-label="Close modal"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
          )}

          <div ref={bodyRef} className="p-6">{children}</div>
        </div>
      </div>
    </Fragment>
  );

  if (typeof window === 'undefined') return null;

  return createPortal(modalContent, document.body);
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M6 18L18 6M6 6l12 12"
      />
    </svg>
  );
}

interface ModalFooterProps {
  children: ReactNode;
  /** Destructive action, pinned to the left of the footer, apart from Cancel/primary (plan rule 1). */
  danger?: ReactNode;
  className?: string;
}

export function ModalFooter({ children, danger, className = '' }: ModalFooterProps) {
  return (
    <div
      className={`mt-4 -mx-6 -mb-6 flex flex-wrap items-center gap-3 rounded-b-3xl border-t border-[var(--border)] bg-[var(--secondary)] px-6 py-4 ${danger ? 'justify-between' : 'justify-end'} ${className}`}
    >
      {danger && <div className="flex items-center gap-3">{danger}</div>}
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}
