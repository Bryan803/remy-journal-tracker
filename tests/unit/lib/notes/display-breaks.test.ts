import { describe, expect, it } from 'vitest';
import { reminderLateDays } from '@/lib/notes/display';
import type { Note } from '@/types/database';

const note = (reminder_at: string) => ({ id: 'n', title: 'Call bank', reminder_at, is_completed: false }) as unknown as Note;

describe('reminderLateDays with break days', () => {
  it('subtracts break days between the reminder day and today', () => {
    expect(reminderLateDays(note('2026-08-10T03:00:00Z'), 'UTC', '2026-08-15', new Set(['2026-08-11', '2026-08-12']))).toBe(3);
  });
  it('is 0 while today is a break day', () => {
    expect(reminderLateDays(note('2026-08-10T03:00:00Z'), 'UTC', '2026-08-15', new Set(['2026-08-15']))).toBe(0);
  });
});
