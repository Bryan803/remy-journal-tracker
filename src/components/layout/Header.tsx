'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

export function Header() {
  const pathname = usePathname();

  const getPageTitle = () => {
    if (pathname === '/') return 'Home';
    if (pathname.startsWith('/habits')) return 'Habits';
    if (pathname.startsWith('/journal')) return 'Journal';
    if (pathname.startsWith('/stats')) return 'Statistics';
    if (pathname.startsWith('/settings')) return 'Settings';
    if (pathname.startsWith('/day')) return 'Day View';
    return 'Remy';
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:color-mix(in_srgb,var(--background)_88%,transparent)] backdrop-blur-xl">
      <div className="flex h-16 items-center justify-between px-4 md:px-7">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 md:hidden">
            <span className="text-xl font-bold text-[#356859] dark:text-[#9bc7b4]">
              R
            </span>
          </Link>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--foreground)]">
            {getPageTitle()}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
