import { describe, expect, it } from 'vitest';
import { validateNoteInput } from '@/lib/notes/validation';

describe('validateNoteInput', () => {
  it('whitelists fields and trims the title', () => {
    const result = validateNoteInput({ title: '  Hi ', body: 'b', type: 'regular', evil: 1, user_id: 'x' } as never);
    expect(result).toEqual({
      ok: true,
      value: { title: 'Hi', body: 'b', type: 'regular', reminder_at: null, is_pinned: false, is_private: false },
    });
  });

  it('rejects blank and oversized titles', () => {
    expect(validateNoteInput({ title: '  ', body: '', type: 'regular' }).ok).toBe(false);
    expect(validateNoteInput({ title: 'x'.repeat(201), body: '', type: 'regular' }).ok).toBe(false);
  });

  it('rejects oversized bodies', () => {
    expect(validateNoteInput({ title: 't', body: 'x'.repeat(20001), type: 'regular' }).ok).toBe(false);
  });

  it('rejects unknown types', () => {
    expect(validateNoteInput({ title: 't', body: '', type: 'other' as never }).ok).toBe(false);
  });

  it('requires a valid reminder_at for reminders and clears it otherwise', () => {
    expect(validateNoteInput({ title: 't', body: '', type: 'reminder', reminder_at: 'nope' }).ok).toBe(false);
    expect(validateNoteInput({ title: 't', body: '', type: 'reminder' }).ok).toBe(false);
    const regular = validateNoteInput({ title: 't', body: '', type: 'regular', reminder_at: '2026-11-15T10:00:00Z' });
    expect(regular.ok && regular.value.reminder_at).toBeNull();
  });

  it('coerces booleans strictly', () => {
    const r = validateNoteInput({ title: 't', body: '', type: 'regular', is_pinned: 'true' as never, is_private: true });
    expect(r.ok && [r.value.is_pinned, r.value.is_private]).toEqual([false, true]);
  });
});
