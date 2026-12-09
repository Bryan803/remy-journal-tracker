'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { destinations, isActivePath, MoreIcon } from './navIcons';

const d = destinations;
const navItems = [d.home, d.planner, d.habits, d.tasks];
const moreItems = [d.journal, d.notes, d.private, d.stats, d.settings];

const nonTextInputTypes = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
const opensKeyboard = (el: Element | null) => {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !nonTextInputTypes.has(el.type);
  return el.isContentEditable;
};

// iOS Safari lifts fixed bottom bars onto the on-screen keyboard, so the nav (and its home-indicator padding)
// would float mid-screen while typing. Hide it whenever a text field has focus on a touch device.
function useSoftKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const touch = window.matchMedia?.('(pointer: coarse)');
    // focusout fires before focus lands on the next field, so read activeElement after it settles.
    const update = () => requestAnimationFrame(() => setOpen(Boolean(touch?.matches) && opensKeyboard(document.activeElement)));
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => { document.removeEventListener('focusin', update); document.removeEventListener('focusout', update); };
  }, []);
  return open;
}

export function BottomNav() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const keyboardOpen = useSoftKeyboardOpen();

  const isActive = (href: string) => isActivePath(pathname, href);

  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = (returnFocus: boolean) => {
    setMoreOpen(false);
    if (returnFocus) moreButtonRef.current?.focus();
  };

  // Menu keyboard pattern: opening focuses the first item; arrows, Home and End move between items;
  // Escape closes and returns focus to the More button; Tab closes and lets focus move on.
  useEffect(() => {
    if (moreOpen) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [moreOpen]);
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus(); };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
    else if (event.key === 'Tab') closeMenu(false);
  };

  return (
    <>
    {/* Stacking: page content (<= z-20) < More backdrop (z-30) < More panel (z-35) < nav (z-40) < Modal (z-50, portaled
        to body). The nav must stay under modals or it covers their footers on phones. */}
    <nav
      aria-label="Main"
      hidden={keyboardOpen}
      className="fixed bottom-0 left-0 right-0 z-40 isolate border-t border-[var(--border)] bg-[color:color-mix(in_srgb,var(--card)_92%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      <div className="flex h-16 items-center justify-around">
        {navItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex h-full w-full flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${
                active
                  ? 'text-[var(--done)]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              <item.icon className="w-6 h-6" />
              <span className="text-xs">{item.label}</span>
            </Link>
          );
        })}
        <button ref={moreButtonRef} type="button" onClick={() => setMoreOpen((open) => !open)} aria-haspopup="menu" aria-expanded={moreOpen} aria-controls={moreOpen ? panelId : undefined} aria-label="More destinations" className={`flex h-full w-full flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${moreOpen || moreItems.some((item) => pathname.startsWith(item.href)) ? 'text-[var(--done)]' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}><MoreIcon className="h-6 w-6" /><span className="text-xs">More</span></button>
      </div>
    </nav>
    {/* After the nav in the DOM, so focus order runs from the More button into its items. */}
    {moreOpen && <><button type="button" tabIndex={-1} aria-label="Close More menu" onClick={() => closeMenu(false)} className="fixed inset-0 z-30 bg-black/30 lg:hidden" /><div ref={menuRef} id={panelId} role="menu" aria-label="More destinations" onKeyDown={onMenuKeyDown} className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-3 right-3 z-[35] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_45px_rgb(28_41_33_/_0.24)] lg:hidden">{moreItems.map((item) => { const active = isActive(item.href); return <Link key={item.href} href={item.href} onClick={() => closeMenu(false)} role="menuitem" tabIndex={-1} aria-current={active ? 'page' : undefined} className={`flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${active ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'text-[var(--foreground)] hover:bg-[var(--secondary)]'}`}><item.icon className={`h-5 w-5 ${active ? 'text-[var(--primary-text)]' : 'text-[var(--muted-foreground)]'}`} />{item.label}</Link>; })}</div></>}
    </>
  );
}
