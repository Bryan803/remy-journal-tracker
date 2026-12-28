import { it, expect } from 'vitest';
import { allDayReminderOffset, reminderLabel, customReminderOffset, addReminder } from '@/lib/planner/reminder-choices';
import { validateReminderOffsets } from '@/lib/planner/validation';
import { reminderFireTime } from '@/lib/planner/reminders';
it.each([['00:00', false, 0], ['09:00', false, -540], ['23:59', false, -1439], ['20:00', true, 240], ['00:00', true, 1440]] as const)('converts %s previous=%s', (time, previous, expected) => {
  const offset = allDayReminderOffset(time, previous);
  expect(offset).toBe(expected);
  expect(Object.is(offset, -0)).toBe(false);
  expect(validateReminderOffsets([offset])).toEqual([offset]);
  expect(reminderFireTime('2026-12-28', null, true, offset, 'UTC').toISOString()).toBe(`2026-12-${previous ? '27' : '28'}T${time}:00.000Z`);
});
it('labels saved offsets and validates custom choices', () => {
  expect(reminderLabel(0, true)).toBe('On the day, 00:00');
  expect(reminderLabel(1500, true)).toBe('2 days before, 23:00');
  expect(customReminderOffset('24', 'hours', true)).toBe(-1440);
  expect(() => customReminderOffset('1.5', 'hours', false)).toThrow('whole');
  expect(() => customReminderOffset('25', 'hours', false)).toThrow('1440');
  expect(() => addReminder([5], 5)).toThrow('already');
  expect(() => addReminder([1,2,3,4,5,6,7,8], 9)).toThrow('8');
});
