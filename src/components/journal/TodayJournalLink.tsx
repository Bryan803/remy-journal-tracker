'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';

interface TodayJournalLinkProps {
  className: string;
  children: React.ReactNode;
}

export function TodayJournalLink({
  className,
  children,
}: TodayJournalLinkProps) {
  const today = useBrowserToday();

  return (
    <Link
      href={today ? `/journal/${today}/edit` : '/journal'}
      className={className}
    >
      {children}
    </Link>
  );
}

function useBrowserToday() {
  return useSyncExternalStore(
    subscribe,
    () => format(new Date(), 'yyyy-MM-dd'),
    () => null
  );
}

function subscribe() {
  return () => {};
}
