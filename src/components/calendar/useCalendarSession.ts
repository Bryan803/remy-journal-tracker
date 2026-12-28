'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadCalendarRange } from '@/lib/calendar-client';
import { parseCalendarUrlState } from '@/lib/calendar-view';
import type { CalendarRangeData } from '@/lib/calendar-range';

/** Loaded ranges, newest first, and the reads still on their way. */
function createCalendarRangeCache(initialRange: CalendarRangeData) {
  let ranges = [initialRange];
  let seenInitial = initialRange;
  let seenRefreshKey = 0;
  const inFlight = new Map<string, Promise<CalendarRangeData>>();
  return {
    /** Fresh server props replace every cached range; a new refresh key drops them so the next read is live. */
    sync(nextInitial: CalendarRangeData, refreshKey: number) {
      if (seenRefreshKey !== refreshKey) {
        seenRefreshKey = refreshKey;
        ranges = [];
      }
      if (seenInitial !== nextInitial) {
        seenInitial = nextInitial;
        ranges = [nextInitial];
      }
    },
    find: (start: string, end: string) => ranges.find((item) => item.startDateKey <= start && item.endDateKey >= end),
    load(start: string, end: string): Promise<CalendarRangeData> {
      const refreshKey = seenRefreshKey;
      const key = `${start}:${end}:${refreshKey}`;
      const pending = inFlight.get(key);
      if (pending) return pending;
      const request = loadCalendarRange(start, end).then((next) => {
        if (seenRefreshKey === refreshKey) ranges = [next, ...ranges.filter((item) => !(item.startDateKey === next.startDateKey && item.endDateKey === next.endDateKey))];
        return next;
      }).finally(() => inFlight.delete(key));
      inFlight.set(key, request);
      return request;
    },
  };
}

/** The selected day, view and loaded ranges. A screen that shows more than one calendar owns one session for all of them. */
export function useCalendarSession(initialRange: CalendarRangeData, todayKey: string) {
  const searchParams = useSearchParams();
  const url = useMemo(() => parseCalendarUrlState(searchParams?.get('view'), searchParams?.get('date'), todayKey), [searchParams, todayKey]);
  const [selection, setSelection] = useState(url);
  const [cache] = useState(() => createCalendarRangeCache(initialRange));
  const [reloadAttempt, setReloadAttempt] = useState(0);
  return { url, selection, setSelection, cache, reloadAttempt, retry: () => setReloadAttempt((value) => value + 1) };
}

export type CalendarSession = ReturnType<typeof useCalendarSession>;
