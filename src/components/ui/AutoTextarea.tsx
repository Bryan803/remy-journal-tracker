'use client';

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

/**
 * AutoTextarea — a single-line-feel textarea that WRAPS long text (so the whole value is visible
 * while typing) and auto-grows to fit its content. Replaces `<input type="text">` for free-text
 * name/title/label fields.
 *
 * Growth uses `field-sizing: content` where supported (Chrome/Android) and a scrollHeight JS
 * fallback everywhere else (Firefox, iOS Safari) — both targets we ship to.
 *
 * When inside a form that submits on Enter, pass `submitOnEnter` so Enter (without Shift) submits
 * the form instead of inserting a newline, preserving the prior single-line input UX.
 */
export function AutoTextarea({ submitOnEnter = false, className = '', onInput, onKeyDown, rows = 1, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { submitOnEnter?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  // Fit the initial value (and any external value changes) before paint.
  useLayoutEffect(() => {
    if (ref.current) resize(ref.current);
  }, [props.value]);

  return (
    <textarea
      ref={ref}
      rows={rows}
      onInput={(event) => { resize(event.currentTarget); onInput?.(event); }}
      onKeyDown={(event) => {
        if (submitOnEnter && event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
        onKeyDown?.(event);
      }}
      className={`resize-none [field-sizing:content] ${className}`}
      {...props}
    />
  );
}
