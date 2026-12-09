'use client';

import { useEffect, useRef, useState } from 'react';

export interface PlannerToastState {
  /** Changes when a new toast replaces the old one (restarts the auto-dismiss timer). */
  id: number;
  message: string;
  tone?: 'info' | 'error';
  /** Undo or Retry. Without one, the button slot reads "Dismiss". */
  action?: { label: string; run: () => void };
  busy?: boolean;
  /** Move keyboard focus to the action button when the toast appears (the control that was used has gone away). */
  focus?: boolean;
}

const AUTO_DISMISS_MS = 10_000;

/**
 * A Planner toast with one action (Undo/Retry). The live region stays mounted so every new message is announced, and the
 * action button keeps its place (it becomes "Dismiss" once the action is done) so keyboard focus is never dropped.
 */
export function PlannerUndoToast({ toast, onDismiss }: { toast: PlannerToastState | null; onDismiss: () => void }) {
  return <div
    aria-live="polite"
    aria-atomic="true"
    className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex justify-center sm:left-auto sm:right-4 lg:bottom-4"
  >
    {toast && <ToastCard key={toast.id} toast={toast} onDismiss={onDismiss} />}
  </div>;
}

/** Times out after a while, but not while it has focus or the pointer, or while its action runs. */
function ToastCard({ toast, onDismiss }: { toast: PlannerToastState; onDismiss: () => void }) {
  const [held, setHeld] = useState(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const { message, busy } = toast;
  // Only on appearance: a toast that changes its text in place keeps focus where the user has it.
  useEffect(() => {
    if (toast.focus) actionRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (held || busy) return;
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [message, held, busy, onDismiss]);

  const error = toast.tone === 'error';
  return <div
    className={`pointer-events-auto flex w-full max-w-[24rem] items-center gap-2 rounded-2xl border py-2 pl-4 pr-2 shadow-[0_18px_45px_rgb(28_41_33_/_0.2)] animate-slide-in ${error ? 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]' : 'border-[var(--ring)] bg-[var(--card)] text-[var(--foreground)]'}`}
    onFocus={() => setHeld(true)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false); }}
    onPointerEnter={() => setHeld(true)}
    onPointerLeave={() => setHeld(false)}
  >
    <p className="flex-1 text-sm font-medium">{message}</p>
    <button
      ref={actionRef}
      type="button"
      // aria-disabled, not disabled: a disabled button would drop keyboard focus while the undo runs.
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : toast.action ? toast.action.run : onDismiss}
      className={`min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-disabled:opacity-60 ${error ? 'text-current' : 'text-[var(--primary-text)]'}`}
    >
      {busy ? 'Undoing…' : toast.action?.label ?? 'Dismiss'}
    </button>
    {toast.action && <button type="button" aria-label="Dismiss" onClick={onDismiss} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M6 18 18 6M6 6l12 12" strokeWidth="2" strokeLinecap="round" /></svg>
    </button>}
  </div>;
}
