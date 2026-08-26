import { addCalendarDays, assertDateKey } from '@/lib/calendar-date';

export function minutesFromTime(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function timeFromMinutes(minutes: number) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

export function endDateForDuration(dateKey: string, startTime: string, durationMinutes: number) {
  const occupiedDayOffset = Math.floor((minutesFromTime(startTime) + durationMinutes - 1) / 1440);
  return addCalendarDays(dateKey, occupiedDayOffset);
}

/** Resolves a profile-local DATE + TIME to an instant, including DST offset changes. */
export function localDateTimeUtc(dateKey: string, time: string, timeZone: string) {
  assertDateKey(dateKey);
  const normalizedTime = time.slice(0, 5);
  let candidate = Date.parse(`${dateKey}T${normalizedTime}:00.000Z`);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(candidate));
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
    const localAsUtc = Date.parse(`${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}.000Z`);
    const desiredAsUtc = Date.parse(`${dateKey}T${normalizedTime}:00.000Z`);
    const corrected = candidate + desiredAsUtc - localAsUtc;
    if (corrected === candidate) break;
    candidate = corrected;
  }
  return new Date(candidate);
}

export function localPartsFromTimestamp(timestamp: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return { dateKey: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` };
}
