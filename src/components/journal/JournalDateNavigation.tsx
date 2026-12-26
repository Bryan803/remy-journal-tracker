'use client';

import Link from 'next/link';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { buttonClass } from '@/components/ui';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/strokeIcon';
import { useTodayKey } from './useTodayKey';

interface JournalDateNavigationProps {
  date: string;
  timeZone: string;
  mode?: 'read' | 'edit';
}

export function JournalDateNavigation({
  date,
  timeZone,
  mode = 'read',
}: JournalDateNavigationProps) {
  const today = useTodayKey(timeZone);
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
