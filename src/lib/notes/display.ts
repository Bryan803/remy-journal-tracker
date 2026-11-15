import { addCalendarDays, calendarDaysBetween, dateKeyFromTimestamp, formatCalendarDateKey } from '@/lib/calendar-date';
import { breakAwareDaysLate } from '@/lib/breaks';
import { localDateTimeUtc, localPartsFromTimestamp } from '@/lib/planner/time';
import type { Note } from '@/types/database';

export type NotesFilter = 'all' | 'pinned' | 'recent';

/** "Recent" = edited within the last 7 calendar days (profile time zone). */
export const RECENT_DAYS = 7;

/** Pinned first, then most recently updated. */
export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return b.updated_at.localeCompare(a.updated_at);
  });
}

export function filterNotes(notes: Note[], query: string, filter: NotesFilter, timeZone: string, todayKey: string): Note[] {
  const q = query.trim().toLocaleLowerCase();
  return notes.filter((note) => {
    if (filter === 'pinned' && !note.is_pinned) return false;
    if (filter === 'recent' && calendarDaysBetween(dateKeyFromTimestamp(note.updated_at, timeZone), todayKey) >= RECENT_DAYS) return false;
    if (!q) return true;
    return note.title.toLocaleLowerCase().includes(q) || (note.body ?? '').toLocaleLowerCase().includes(q);
  });
}

/** Active reminders by time: overdue days first, then today, then later. Reminders without a time go last. */
export function sortReminders(reminders: Note[]): Note[] {
  return [...reminders].sort((a, b) => {
    if (!a.reminder_at) return 1;
    if (!b.reminder_at) return -1;
    return a.reminder_at.localeCompare(b.reminder_at);
  });
}

export function reminderLateDays(note: Note, timeZone: string, todayKey: string, breakDays?: ReadonlySet<string>): number {
  if (!note.reminder_at || note.is_completed) return 0;
  return breakAwareDaysLate(dateKeyFromTimestamp(note.reminder_at, timeZone), todayKey, breakDays);
}

function shortDate(dateKey: string, todayKey: string) {
  const sameYear = dateKey.slice(0, 4) === todayKey.slice(0, 4);
  return formatCalendarDateKey(dateKey, sameYear ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Short day label for a reminder tile: "Today", "Tomorrow", "Fri 20 Nov". */
export function reminderDayLabel(timestamp: string, timeZone: string, todayKey: string): string {
  const dateKey = dateKeyFromTimestamp(timestamp, timeZone);
  if (dateKey === todayKey) return 'Today';
  if (dateKey === addCalendarDays(todayKey, 1)) return 'Tomorrow';
  return shortDate(dateKey, todayKey);
}

/** Full reminder time in the profile time zone: "Thu 12 Nov · 10:00", "Today · 18:00". */
export function reminderWhenLabel(timestamp: string, timeZone: string, todayKey: string): string {
  const { time } = localPartsFromTimestamp(timestamp, timeZone);
  return `${reminderDayLabel(timestamp, timeZone, todayKey)} · ${time}`;
}

/** Edited label for list rows: "Today", "Yesterday", "Thu", "12 Nov". */
export function editedLabel(timestamp: string, timeZone: string, todayKey: string): string {
  const dateKey = dateKeyFromTimestamp(timestamp, timeZone);
  const days = calendarDaysBetween(dateKey, todayKey);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return formatCalendarDateKey(dateKey, { weekday: 'short' });
  const sameYear = dateKey.slice(0, 4) === todayKey.slice(0, 4);
  return formatCalendarDateKey(dateKey, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Profile-local DATE + TIME -> ISO instant. Never `new Date('YYYY-MM-DD')` (that is UTC midnight). */
export function reminderInstant(dateKey: string, time: string, timeZone: string): string {
  return localDateTimeUtc(dateKey, time, timeZone).toISOString();
}

export interface QuickTime {
  label: string;
  dateKey: string;
  time: string;
}

/** "Today 18:00" (only while still ahead) and "Tomorrow 09:00". */
export function quickReminderTimes(todayKey: string, timeZone: string, now: number): QuickTime[] {
  const options: QuickTime[] = [];
  if (localDateTimeUtc(todayKey, '18:00', timeZone).getTime() > now) {
    options.push({ label: 'Today 18:00', dateKey: todayKey, time: '18:00' });
  }
  options.push({ label: 'Tomorrow 09:00', dateKey: addCalendarDays(todayKey, 1), time: '09:00' });
  return options;
}

export function excerpt(body: string): string {
  return body.replace(/\s+/g, ' ').trim();
}
