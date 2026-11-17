'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { takeQuickAddLines } from '@/lib/tasks/list';

const DESKTOP_POINTER = '(hover: hover) and (pointer: fine)';

/**
 * QuickAdd — the notepad-style add box. Enter adds what was typed, clears the box and keeps focus so
 * several tasks can be entered in a row; a multi-line paste adds one task per line.
 *
 * Self-contained on purpose (it is reused outside the Tasks page): the caller only supplies `onAdd`.
 * The box clears optimistically; if `onAdd` reports an error the text comes back, so nothing typed
 * is ever lost. For the same reason a name over 200 characters blocks the add (with a hint) rather than
 * being cut, and a paste of more than 500 lines adds the first 500 and keeps the rest in the box.
 */
export function QuickAdd({ onAdd, placeholder = 'Add a task…', autoFocusDesktop = false }: {
  onAdd: (names: string[]) => Promise<{ error: Error | null }>;
  placeholder?: string;
  /** Focus the box on mount, but only on fine-pointer (desktop) devices so phones never pop the keyboard. */
  autoFocusDesktop?: boolean;
}) {
  const [text, setText] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  // Set when a paste went over the 500-line limit and the lines after it were kept in the box.
  const [leftOver, setLeftOver] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // AutoTextarea owns its own ref (for auto-grow), so the field is reached through the form.
  const focusInput = () => formRef.current?.querySelector('textarea')?.focus({ preventScroll: true });

  useEffect(() => {
    if (!autoFocusDesktop) return;
    if (window.matchMedia?.(DESKTOP_POINTER).matches) formRef.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [autoFocusDesktop]);

  const { names, tooLong } = takeQuickAddLines(text);
  const label = placeholder.replace(/[….]+$/, '');

  const submit = (whole: string) => {
    // Nothing is cut or dropped: an over-long name blocks the add, and lines past the 500th stay in the box.
    const { names: toAdd, taken: source, rest, tooLong: blocked } = takeQuickAddLines(whole);
    if (toAdd.length === 0 || blocked) return;
    const kept = rest.trim() ? rest : '';
    setText(kept);
    setLeftOver(kept !== '');
    setFailed(null);
    focusInput();
    void onAdd(toAdd).then(({ error }) => {
      if (!error) return;
      // Give the text back above anything typed since, rather than replacing it.
      setText((current) => (current.trim() ? `${source}\n${current}` : source));
      setFailed(source);
    });
  };

  const onSubmit = (event: FormEvent) => { event.preventDefault(); submit(text); };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit(text);
  };

  return (
    <div>
      <form
        ref={formRef}
        onSubmit={onSubmit}
        onClick={(event) => { if (event.target === event.currentTarget) focusInput(); }}
        className="flex cursor-text items-start gap-1 rounded-2xl border border-[var(--border)] bg-[var(--card)] py-1 pl-3 pr-1 transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--ring)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_25%,transparent)]"
      >
        <span aria-hidden="true" className="pointer-events-none flex h-11 shrink-0 items-center text-[var(--muted-foreground)]"><PlusIcon /></span>
        <AutoTextarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={label}
          placeholder={placeholder}
          enterKeyHint="done"
          autoComplete="off"
          className="max-h-48 min-h-11 min-w-0 flex-1 overflow-y-auto bg-transparent px-2 py-2.5 text-base leading-6 text-[var(--foreground)] caret-[var(--primary)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus-visible:outline-none"
        />
        {names.length > 0 && !tooLong && (
          <button
            type="submit"
            className="interaction-target inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-[var(--primary)] px-3.5 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)]"
          >
            {names.length === 1 ? 'Add' : `Add ${names.length} tasks`}
          </button>
        )}
      </form>
      {/* Always mounted so screen readers announce the hint when it appears. */}
      <p role="status" className="mt-2 px-1 text-sm text-[var(--muted-foreground)] empty:hidden">
        {tooLong ? 'Task names can be up to 200 characters. Shorten the long one to add.' : leftOver ? 'Added the first 500. The rest is still in the box.' : null}
      </p>
      {failed !== null && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-x-2 px-1 text-sm text-[var(--danger)]">
          <span>That didn’t save. Your text is back in the box.</span>
          <button
            type="button"
            onClick={() => submit(text)}
            className="interaction-target min-h-11 rounded-lg px-1.5 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}

function PlusIcon() {
  return <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>;
}
