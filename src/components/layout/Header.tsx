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
    <header className="sticky top-0 z-40 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
      <div className="flex items-center justify-between h-14 px-4 md:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 md:hidden">
            <span className="text-xl font-bold text-green-600 dark:text-green-500">
              R
            </span>
          </Link>
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white">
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
