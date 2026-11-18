'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { FloatingLayer } from '@/components/ui/FloatingLayer';

export interface ActionMenuItem {
  label: string;
  onSelect?: () => void;
  /** Renders the item as a navigation link (still role=menuitem). */
  href?: string;
  destructive?: boolean;
  disabled?: boolean;
}

const ENABLED_ITEM = '[role="menuitem"]:not([disabled])';

/**
 * ActionMenu — an accessible "⋯" menu button following the ARIA menu-button pattern, with its menu
 * rendered in a FloatingLayer so it is never clipped by an `overflow-hidden` card.
 *
 * Keyboard (as BottomNav's More menu): opening focuses the first enabled item; arrows, Home and End
 * move between enabled items; Escape closes and returns focus to the button (from the menu or the
 * button); Tab closes and puts focus back on the button, so the browser's Tab moves on from there
 * rather than from the end of the page, where the portaled menu sits.
 */
export function ActionMenu({ label = 'More actions', items, disabled }: { label?: string; items: ActionMenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const shown = open && !disabled;

  const close = () => { setOpen(false); buttonRef.current?.focus(); };
  const enabledItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ENABLED_ITEM) ?? []);

  // The layer is measured (and hidden) for its first frame, and a hidden item cannot take focus in a
  // browser: focus now for environments without layout, and again once the layer has been placed.
  useEffect(() => {
    if (!shown) return;
    const focusFirst = () => { if (!menuRef.current?.contains(document.activeElement)) menuRef.current?.querySelector<HTMLElement>(ENABLED_ITEM)?.focus(); };
    focusFirst();
    const frame = requestAnimationFrame(focusFirst);
    return () => cancelAnimationFrame(frame);
  }, [shown]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = enabledItems();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus(); };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index < 0 ? items.length - 1 : index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    // No preventDefault: focus is back on the button before the browser moves it, so Tab continues from there.
    else if (event.key === 'Tab') close();
  };
  const select = (item: ActionMenuItem) => { if (item.disabled) return; close(); item.onSelect?.(); };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-controls={shown ? menuId : undefined}
        aria-label={label}
        // aria-disabled, not disabled: a button that goes disabled while focused (e.g. while its row is
        // deleting) would drop focus to the page.
        aria-disabled={disabled || undefined}
        onClick={() => { if (!disabled) setOpen((value) => !value); }}
        onKeyDown={(event) => {
          if (disabled) return;
          if ((event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') && !shown) { event.preventDefault(); setOpen(true); }
          else if (event.key === 'Escape' && shown) { event.preventDefault(); close(); }
        }}
        className="interaction-target inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
      >
        <span aria-hidden="true" className="text-xl leading-none">⋯</span>
      </button>
      <FloatingLayer anchorRef={buttonRef} open={shown} onDismiss={() => setOpen(false)} align="end" gap={4} className="z-[60] min-w-40 rounded-xl border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
        <div ref={menuRef} id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKeyDown}>
          {items.map((item) => {
            const className = `flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:bg-[var(--secondary)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] disabled:opacity-50 ${item.destructive ? 'text-[var(--danger)]' : 'text-[var(--foreground)]'}`;
            return item.href ? (
              <Link key={item.label} href={item.href} role="menuitem" tabIndex={-1} onClick={() => setOpen(false)} className={className}>{item.label}</Link>
            ) : (
              <button key={item.label} type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} onClick={() => select(item)} className={className}>{item.label}</button>
            );
          })}
        </div>
      </FloatingLayer>
    </>
  );
}
