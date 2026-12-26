import { useSyncExternalStore } from 'react';
import { dateKeyFromDate } from '@/lib/calendar-date';

/** Today in the profile's time zone; null until hydrated. Checked again when the page comes back into view. */
export function useTodayKey(timeZone: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => dateKeyFromDate(new Date(), timeZone),
    () => null
  );
}

function subscribe(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}
