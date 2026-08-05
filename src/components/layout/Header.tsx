'use client';

import Link from 'next/link';
import { ThemeToggle } from './ThemeToggle';

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:color-mix(in_srgb,var(--background)_88%,transparent)] backdrop-blur-xl md:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2" aria-label="re;My home">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#356859] text-sm font-bold text-white dark:bg-[#78a897]">
            R
          </span>
          <span className="text-lg font-bold tracking-tight text-[var(--foreground)]">re;My</span>
        </Link>
        <div>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
