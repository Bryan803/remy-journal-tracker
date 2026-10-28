'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { buttonClass } from '@/components/ui';

interface JournalDateNavigationProps {
  date: string;
  mode?: 'read' | 'edit';
}

export function JournalDateNavigation({
  date,
  mode = 'read',
}: JournalDateNavigationProps) {
  const today = useBrowserToday();
  const currentDate = parseISO(date);
  const prevDate = format(subDays(currentDate, 1), 'yyyy-MM-dd');
  const nextDate = format(addDays(currentDate, 1), 'yyyy-MM-dd');
  const routeFor = (targetDate: string) =>
    `/journal/${targetDate}${mode === 'edit' ? '/edit' : ''}`;
  const isToday = date === today;
  const isFuture = today ? date > today : false;

  return (
    <div className="flex items-center gap-2">
      <Link
        href={routeFor(prevDate)}
        className={buttonClass('ghost', 'icon')}
        aria-label="Previous day"
      >
        <ChevronLeftIcon className="w-5 h-5" />
      </Link>

      {today && !isToday && (
        <Link href={routeFor(today)} className={buttonClass('ghost', 'sm')}>
          Today
        </Link>
      )}

      {!isFuture && (
        <Link
          href={routeFor(nextDate)}
          className={buttonClass('ghost', 'icon')}
          aria-label="Next day"
        >
          <ChevronRightIcon className="w-5 h-5" />
        </Link>
      )}
    </div>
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

function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}
