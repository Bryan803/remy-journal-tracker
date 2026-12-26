'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { AccountIcon, destinations, isActivePath } from './navIcons';

const navItems = Object.values(destinations);

const SIDEBAR_STATE_EVENT = 'remy-sidebar-preference-change';

function subscribeToSidebarPreference(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(SIDEBAR_STATE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(SIDEBAR_STATE_EVENT, onStoreChange);
  };
}

function getSidebarPreference() {
  return window.localStorage.getItem('remy-sidebar-collapsed') === 'true';
}

function getServerSidebarPreference() {
  return false;
}

export function Sidebar() {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(
    subscribeToSidebarPreference,
    getSidebarPreference,
    getServerSidebarPreference
  );

  const toggleCollapsed = () => {
    window.localStorage.setItem('remy-sidebar-collapsed', String(!collapsed));
    window.dispatchEvent(new Event(SIDEBAR_STATE_EVENT));
  };

  const isActive = (href: string) => isActivePath(pathname, href);

  return (
    <aside className={`sticky top-0 hidden h-screen shrink-0 border-r border-[var(--border)] bg-[var(--card)] transition-[width] lg:flex lg:flex-col ${collapsed ? 'w-20' : 'w-64'}`}>
      <div className={`flex h-16 items-center border-b border-[var(--border)] ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <button onClick={toggleCollapsed} className="flex items-center gap-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] shadow-sm">
            <span className="text-lg font-bold tracking-[-0.04em] text-[var(--primary-foreground)]">re;</span>
          </div>
          {!collapsed && <span className="text-xl font-bold tracking-tight text-[var(--foreground)]">re;my</span>}
        </button>
      </div>

      <nav className="flex-1 space-y-1.5 px-3 py-5">
        {navItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              aria-label={collapsed ? item.label : undefined}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${collapsed ? 'justify-center' : ''} ${
                active
                  ? 'bg-[var(--primary-soft)] text-[var(--done)] shadow-sm'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'
              }`}
            >
              {active && !collapsed && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-[var(--done)]" />}
              <item.icon className="w-5 h-5 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:scale-110" />
              {!collapsed && <span className="font-medium">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className={`border-t border-[var(--border)] ${collapsed ? 'space-y-3 p-3' : 'p-4'}`}>
        <div className={`flex items-center ${collapsed ? 'flex-col gap-3' : 'justify-between'}`}>
          <ThemeToggle />
          {!collapsed && <Link href="/settings" className="rounded-lg p-2 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]" aria-label="Account and settings"><AccountIcon className="h-5 w-5" /></Link>}
        </div>
        {!collapsed && <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">re;my v0.1.0</p>}
      </div>
    </aside>
  );
}
