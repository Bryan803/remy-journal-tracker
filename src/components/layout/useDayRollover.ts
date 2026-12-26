'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { dateKeyFromDate } from '@/lib/calendar-date';

const CHECK_EVERY_MS = 60_000;
/** A device clock that disagrees with the server would otherwise ask for a refresh on every check. */
const RETRY_AFTER_MS = 10 * 60_000;
const TEXT_FIELD = 'textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"])';
/** `data-unsaved` marks work a new day would take off the page: a running timer, or typed text not saved yet. */
const OPEN_WORK = '[role="dialog"], [role="alertdialog"], dialog[open], [data-unsaved]';

function isUserBusy() {
  return Boolean(document.activeElement?.matches(TEXT_FIELD) || document.querySelector(OPEN_WORK));
}

/**
 * Refreshes an open page once the profile's day is no longer `todayKey`. A page whose `?date=` is the day that just
 * ended was following today, so that parameter is dropped and the server picks the new day; any other date stays.
 */
export function useDayRollover(todayKey: string, timeZone: string): void {
  const router = useRouter();
  const followedDay = useRef(todayKey);

  useEffect(() => {
    let lastDay = '';
    let lastAttempt = 0;
    const urlFollows = () => new URLSearchParams(window.location.search).get('date') === followedDay.current;
    const check = () => {
      const now = Date.now();
      const day = dateKeyFromDate(new Date(now), timeZone);
      // Another refresh (a save, for example) can bring the new `todayKey` first while the URL still holds the old day.
      const leftBehind = followedDay.current !== todayKey;
      if (day === todayKey && !leftBehind) return;
      // A refresh without a connection falls back to a full page load, which would lose the page.
      if (isUserBusy() || !navigator.onLine) return;
      if (!leftBehind && day === lastDay && now - lastAttempt < RETRY_AFTER_MS) return;
      lastDay = day;
      lastAttempt = now;
      if (urlFollows()) {
        const url = new URL(window.location.href);
        url.searchParams.delete('date');
        window.history.replaceState(null, '', `${url.pathname}${url.search}`);
      }
      followedDay.current = todayKey;
      router.refresh();
    };
    const checkWhenVisible = () => { if (document.visibilityState === 'visible') check(); };

    if (followedDay.current !== todayKey) {
      if (urlFollows()) check();
      else followedDay.current = todayKey;
    }
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', checkWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', checkWhenVisible);
    };
  }, [router, timeZone, todayKey]);
}

/** For pages rendered on the server. */
export function DayRollover({ todayKey, timeZone }: { todayKey: string; timeZone: string }) {
  useDayRollover(todayKey, timeZone);
  return null;
}
