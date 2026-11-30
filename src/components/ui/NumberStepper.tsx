'use client';

import { useRef, useState } from 'react';
import { parseDecimalInput } from '@/lib/numbers';

/**
 * NumberStepper — `[−] [input] [+]` with an optional centred label above (e.g. "0 / 3 pages").
 * All controls are 44px tall. The input is `type="text"` with `inputMode="decimal"` (no native
 * spinner), selects its contents on focus, commits on Enter/blur, reverts to the last committed
 * value on invalid input, and clamps at a floor of 0. Integer-only parsing here; S7 swaps in the
 * comma-tolerant decimal parser.
 *
 * When the label changes it rolls (up for a larger value, down for a smaller one). The outgoing copy
 * is drawn from `data-text` by CSS on an aria-hidden span, so only the real value is in the DOM text.
 */
export function NumberStepper({ value, step = 1, min = 0, max, label, ariaLabel, disabled, clearOnEnter = false, onCommit }: {
  value: number;
  step?: number;
  min?: number;
  max?: number;
  label?: string;
  ariaLabel: string;
  disabled?: boolean;
  clearOnEnter?: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(clearOnEnter ? '' : String(value));
  const [lastValue, setLastValue] = useState(value);
  // Typed text not yet committed, and the newest value this control committed that `value` has not reached yet.
  const [typing, setTyping] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Label roll: the outgoing label and the direction it rolls, keyed so each change restarts the motion.
  const [roll, setRoll] = useState<{ label?: string; value: number; key: number; prev: string | null; dir: 'up' | 'down' }>({ label, value, key: 0, prev: null, dir: 'up' });
  if (label !== roll.label) {
    setRoll({ label, value, key: roll.key + 1, prev: roll.label ?? null, dir: value < roll.value ? 'down' : 'up' });
  }

  // Sync the field when the committed value changes from outside (e.g. optimistic update),
  // adjusting state during render instead of in an effect. In delta mode the field stays empty
  // regardless of value changes — only lastValue is tracked (buttons read `value` directly).
  // An older value arriving while the user types, or before the newest commit lands, never
  // overwrites the field.
  if (value !== lastValue) {
    setLastValue(value);
    if (value === pending) setPending(null);
    if (!clearOnEnter && !typing && (pending === null || value === pending)) setDraft(String(value));
  }

  const send = (next: number) => {
    if (next === value) { setPending(null); return; }
    setPending(next);
    onCommit(next);
  };

  const clamp = (next: number) => {
    let result = Math.max(min, next);
    if (typeof max === 'number') result = Math.min(max, result);
    return result;
  };

  const parse = (text: string): number | null => parseDecimalInput(text);

  const commit = (text: string) => {
    if (clearOnEnter) {
      // Delta mode: typed text is a signed change applied to the current value.
      // Empty / lone sign → parse returns null → no-op. Always clear the field.
      const parsed = parse(text);
      if (parsed !== null) {
        const next = clamp(value + parsed);
        send(next);
      }
      setTyping(false);
      setDraft('');
      return;
    }
    setTyping(false);
    const parsed = parse(text);
    if (parsed === null) {
      setPending(null);
      setDraft(String(value)); // revert on invalid
      return;
    }
    const next = clamp(parsed);
    setDraft(String(next));
    send(next);
  };

  const bump = (delta: number) => {
    const next = clamp(value + delta);
    if (!clearOnEnter) setDraft(String(next));
    send(next);
  };

  return (
    <div className="inline-flex flex-col items-center gap-1">
      {label && (
        <span className="number-roll text-xs font-medium text-[var(--muted-foreground)] tabular-nums">
          <span key={roll.key} className="number-roll__value" data-roll={roll.key > 0 ? roll.dir : undefined}>{label}</span>
          {roll.key > 0 && roll.prev && <span key={`prev-${roll.key}`} className="number-roll__prev" aria-hidden="true" data-text={roll.prev} data-roll={roll.dir} />}
        </span>
      )}
      <div className="inline-flex items-stretch overflow-hidden rounded-xl border border-[var(--border)]">
        <button type="button" disabled={disabled} aria-label={`Decrease ${ariaLabel}`} onClick={() => bump(-step)} className="stepper-btn inline-flex h-11 w-11 items-center justify-center text-[var(--foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          aria-label={clearOnEnter ? `Add to or subtract from ${ariaLabel}; press Enter` : ariaLabel}
          value={draft}
          placeholder={clearOnEnter ? '＋/－' : undefined}
          disabled={disabled}
          onFocus={(event) => event.target.select()}
          onChange={(event) => { setTyping(true); setDraft(event.target.value); }}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit((event.target as HTMLInputElement).value); inputRef.current?.blur(); } }}
          className="h-11 w-16 border-x border-[var(--border)] bg-[var(--background)] text-center text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
        />
        <button type="button" disabled={disabled} aria-label={`Increase ${ariaLabel}`} onClick={() => bump(step)} className="stepper-btn inline-flex h-11 w-11 items-center justify-center text-[var(--foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>
    </div>
  );
}
