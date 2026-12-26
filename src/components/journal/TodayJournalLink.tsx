'use client';

import Link from 'next/link';
import { useTodayKey } from './useTodayKey';

interface TodayJournalLinkProps {
  timeZone: string;
  className: string;
  children: React.ReactNode;
}

export function TodayJournalLink({
  timeZone,
  className,
  children,
}: TodayJournalLinkProps) {
  const today = useTodayKey(timeZone);

  return (
    <Link
      href={today ? `/journal/${today}/edit` : '/journal'}
      className={className}
    >
      {children}
    </Link>
  );
}
