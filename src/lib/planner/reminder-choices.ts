export interface ReminderChoice { value: number; label: string; group: 'before' | 'after' }

/** Reminder offsets in minutes relative to start: positive = before start, negative = after start. */
export const REMINDER_CHOICES: readonly ReminderChoice[] = [
  { value: 0, label: 'At start', group: 'before' },
  { value: 10, label: '10 min', group: 'before' },
  { value: 30, label: '30 min', group: 'before' },
  { value: 60, label: '1 hour', group: 'before' },
  { value: 1440, label: '1 day', group: 'before' },
  { value: -5, label: '5 min after', group: 'after' },
  { value: -15, label: '15 min after', group: 'after' },
  { value: -30, label: '30 min after', group: 'after' },
  { value: -60, label: '1 hour after', group: 'after' },
];
