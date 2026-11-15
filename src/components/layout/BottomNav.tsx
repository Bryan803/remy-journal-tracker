'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { destinations, isActivePath, MoreIcon } from './navIcons';

const d = destinations;
const navItems = [d.home, d.planner, d.habits, d.journal];
const moreItems = [d.tasks, d.notes, d.private, d.stats, d.settings];

export function BottomNav() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isActive = (href: string) => isActivePath(pathname, href);

  return (
    <>
    {moreOpen && <><button aria-label="Close More menu" onClick={() => setMoreOpen(false)} className="fixed inset-0 z-30 bg-black/30 lg:hidden" /><div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-3 right-3 z-[35] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_45px_rgb(28_41_33_/_0.24)] lg:hidden" role="menu" aria-label="More destinations">{moreItems.map((item) => { const active = isActive(item.href); return <Link key={item.href} href={item.href} onClick={() => setMoreOpen(false)} role="menuitem" aria-current={active ? 'page' : undefined} className={`flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${active ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'text-[var(--foreground)] hover:bg-[var(--secondary)]'}`}><item.icon className={`h-5 w-5 ${active ? 'text-[var(--primary-text)]' : 'text-[var(--muted-foreground)]'}`} />{item.label}</Link>; })}</div></>}
    {/* Stacking: page content (<= z-20) < More backdrop (z-30) < More menu (z-35) < nav (z-40) < Modal (z-50, portaled
        to body). The nav must stay under modals or it covers their footers on phones. */}
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 isolate border-t border-[var(--border)] bg-[color:color-mix(in_srgb,var(--card)_92%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      <div className="flex h-16 items-center justify-around">
        {navItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex h-full w-full flex-col items-center justify-center gap-1 transition-colors ${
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
        <button onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen} aria-label="More destinations" className={`flex h-full w-full flex-col items-center justify-center gap-1 transition-colors ${moreOpen || moreItems.some((item) => pathname.startsWith(item.href)) ? 'text-[var(--done)]' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}><MoreIcon className="h-6 w-6" /><span className="text-xs">More</span></button>
      </div>
    </nav>
    </>
  );
}
