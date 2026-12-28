interface ReminderChoice { value: number; label: string; group: 'before' | 'after' }

const durations = [5, 10, 15, 30, 60];
/** Positive offsets fire before start; negative offsets fire after start. */
export const REMINDER_CHOICES: readonly ReminderChoice[] = [
  { value: 0, label: 'At start', group: 'before' },
  ...durations.map((value): ReminderChoice => ({ value, label: value === 60 ? '1 hour' : `${value} min`, group: 'before' })),
  { value: 1440, label: '1 day', group: 'before' },
  ...durations.map((value): ReminderChoice => ({ value: -value, label: value === 60 ? '1 hour after' : `${value} min after`, group: 'after' })),
];

export function allDayReminderOffset(time: string, previousDay: boolean): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Choose a valid time.');
  const [hours, minutes] = time.split(':').map(Number);
  return (previousDay ? 1440 : 0) - (hours * 60 + minutes) || 0;
}

export function reminderLabel(offset: number, isAllDay = false): string {
  if (isAllDay) {
    const day = Math.floor(-offset / 1440);
    const minutes = -offset - day * 1440;
    const clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    const when = day === 0 ? 'On the day' : day === -1 ? 'The day before' : `${Math.abs(day)} days ${day < 0 ? 'before' : 'after'}`;
    return `${when}, ${clock}`;
  }
  if (offset === 0) return 'At start';
  const n = Math.abs(offset);
  return `${n % 1440 === 0 ? `${n / 1440} d` : n % 60 === 0 ? `${n / 60} h` : `${n} min`}${offset < 0 ? ' after' : ' before'}`;
}

export function customReminderOffset(amount: string, unit: 'minutes' | 'hours', after: boolean): number {
  const n = Number(amount);
  if (!amount.trim() || !Number.isInteger(n)) throw new Error('Enter a whole number.');
  const minutes = n * (unit === 'hours' ? 60 : 1);
  if (minutes < 1 || minutes > 1440) throw new Error('Choose between 1 and 1440 minutes in total.');
  return after ? -minutes : minutes;
}

export function addReminder(values: number[], offset: number): number[] {
  if (values.includes(offset)) throw new Error('That reminder is already selected.');
  if (values.length >= 8) throw new Error('Choose up to 8 reminders.');
  return [...values, offset];
}
