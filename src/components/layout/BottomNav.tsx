'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

const navItems = [
  { href: '/', label: 'Home', icon: HomeIcon },
  { href: '/planner', label: 'Planner', icon: PlannerIcon },
  { href: '/habits', label: 'Habits', icon: CheckCircleIcon },
  { href: '/journal', label: 'Journal', icon: BookOpenIcon },
];

const moreItems = [
  { href: '/tasks', label: 'Tasks', icon: TaskListIcon },
  { href: '/notes', label: 'Notes', icon: NoteIcon },
  { href: '/private', label: 'Private', icon: KeyIcon },
  { href: '/stats', label: 'Statistics', icon: ChartBarIcon },
  { href: '/settings', label: 'Settings', icon: CogIcon },
];

export function BottomNav() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname.startsWith(href);
  };

  return (
    <>
    {moreOpen && <><button aria-label="Close More menu" onClick={() => setMoreOpen(false)} className="fixed inset-0 z-[60] bg-black/30 lg:hidden" /><div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-3 right-3 z-[70] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_45px_rgb(28_41_33_/_0.24)] lg:hidden" role="menu" aria-label="More destinations">{moreItems.map((item) => <Link key={item.href} href={item.href} onClick={() => setMoreOpen(false)} role="menuitem" className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><item.icon className="h-5 w-5 text-[var(--muted-foreground)]" />{item.label}</Link>)}</div></>}
    <nav
      className="fixed bottom-0 left-0 right-0 isolate border-t border-[var(--border)] bg-[color:color-mix(in_srgb,var(--card)_92%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      style={{ zIndex: 100 }}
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
                  ? 'text-[var(--primary)] dark:text-[#a8cfb6]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              <item.icon className="w-6 h-6" />
              <span className="text-xs">{item.label}</span>
            </Link>
          );
        })}
        <button onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen} aria-label="More destinations" className={`flex h-full w-full flex-col items-center justify-center gap-1 transition-colors ${moreOpen || moreItems.some((item) => pathname.startsWith(item.href)) ? 'text-[var(--primary)] dark:text-[#a8cfb6]' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}><MoreIcon className="h-6 w-6" /><span className="text-xs">More</span></button>
      </div>
    </nav>
    </>
  );
}

function MoreIcon({ className }: { className?: string }) { return <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>; }

function TaskListIcon({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>; }

function KeyIcon({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><circle cx="8" cy="12" r="4" strokeWidth="2"/><path strokeLinecap="round" strokeWidth="2" d="M12 12h8m-3 0v3m-3-3v2"/></svg>; }

function HomeIcon({ className }: { className?: string }) {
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
        d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
      />
    </svg>
  );
}

function PlannerIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" strokeWidth={2}/><path strokeLinecap="round" strokeWidth={2} d="M8 3v4m8-4v4M3 10h18M8 14h3m2 0h3m-8 4h3m2 0h3"/></svg>;
}

function CheckCircleIcon({ className }: { className?: string }) {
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
        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function BookOpenIcon({ className }: { className?: string }) {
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
        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
      />
    </svg>
  );
}

function NoteIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 3h9l3 3v15H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 3v4h4M8 12h8M8 16h6"/></svg>;
}

function ChartBarIcon({ className }: { className?: string }) {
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
        d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
      />
    </svg>
  );
}

function CogIcon({ className }: { className?: string }) {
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
        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </svg>
  );
}
