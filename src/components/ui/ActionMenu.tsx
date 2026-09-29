'use client';

import { useId, useRef, useState } from 'react';
import { FloatingLayer } from '@/components/ui/FloatingLayer';

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * ActionMenu — an accessible "⋯" menu button following the ARIA menu-button pattern, with its menu
 * rendered in a FloatingLayer so it is never clipped by an `overflow-hidden` card.
 */
export function ActionMenu({ label = 'More actions', items, disabled }: { label?: string; items: ActionMenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const close = () => { setOpen(false); buttonRef.current?.focus(); };
  const select = (item: ActionMenuItem) => { if (item.disabled) return; close(); item.onSelect(); };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => { if ((event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') && !open) { event.preventDefault(); setOpen(true); } }}
        className="interaction-target inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50"
      >
        <span aria-hidden="true" className="text-xl leading-none">⋯</span>
      </button>
      <FloatingLayer anchorRef={buttonRef} open={open} onDismiss={() => setOpen(false)} align="end" gap={4} className="z-[60] min-w-40 rounded-xl border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
        <div id={menuId} role="menu" aria-label={label} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); close(); } }}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => select(item)}
              className={`flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:bg-[var(--secondary)] disabled:opacity-50 ${item.destructive ? 'text-[#a33f3f] dark:text-[#f0aaaa]' : 'text-[var(--foreground)]'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </FloatingLayer>
    </>
  );
}
