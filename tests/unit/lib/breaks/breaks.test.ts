import { describe, expect, it } from 'vitest';
import { activeBreak, breakAwareDaysLate, breakDaySet, overlapsExisting, validateBreakInput } from '@/lib/breaks';

const brk = (id: string, start_date: string, end_date: string) => ({ id, start_date, end_date });

describe('breakDaySet', () => {
  it('returns inclusive break days clipped to the range', () => {
    const set = breakDaySet([brk('a', '2026-11-10', '2026-11-14')], '2026-11-12', '2026-11-20');
    expect([...set].sort()).toEqual(['2026-11-12', '2026-11-13', '2026-11-14']);
  });
  it('merges several breaks and ignores ones outside the range', () => {
    const set = breakDaySet([brk('a', '2026-11-01', '2026-11-02'), brk('b', '2026-12-01', '2026-12-01'), brk('c', '2026-11-05', '2026-11-05')], '2026-11-02', '2026-11-30');
    expect([...set].sort()).toEqual(['2026-11-02', '2026-11-05']);
  });
  it('is empty for an inverted range', () => {
    expect(breakDaySet([brk('a', '2026-11-01', '2026-11-05')], '2026-11-09', '2026-11-01').size).toBe(0);
  });
});

describe('activeBreak', () => {
  const list = [brk('a', '2026-11-10', '2026-11-14')];
  it('finds the break containing today, inclusive of both ends', () => {
    expect(activeBreak(list, '2026-11-10')?.id).toBe('a');
    expect(activeBreak(list, '2026-11-14')?.id).toBe('a');
  });
  it('returns null outside any break', () => {
    expect(activeBreak(list, '2026-11-09')).toBeNull();
    expect(activeBreak(list, '2026-11-15')).toBeNull();
  });
});

describe('overlapsExisting', () => {
  const list = [brk('a', '2026-11-10', '2026-11-14')];
  it('detects overlap including touching end days', () => {
    expect(overlapsExisting({ start_date: '2026-11-14', end_date: '2026-11-16' }, list)).toBe(true);
    expect(overlapsExisting({ start_date: '2026-11-01', end_date: '2026-11-10' }, list)).toBe(true);
    expect(overlapsExisting({ start_date: '2026-11-11', end_date: '2026-11-12' }, list)).toBe(true);
  });
  it('allows adjacent ranges', () => {
    expect(overlapsExisting({ start_date: '2026-11-15', end_date: '2026-11-16' }, list)).toBe(false);
    expect(overlapsExisting({ start_date: '2026-11-08', end_date: '2026-11-09' }, list)).toBe(false);
  });
  it('ignores the break being edited', () => {
    expect(overlapsExisting({ start_date: '2026-11-11', end_date: '2026-11-12' }, list, 'a')).toBe(false);
  });
});

describe('validateBreakInput', () => {
  it('normalises a valid input and trims the label', () => {
    expect(validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-12', label: '  Trip  ' })).toEqual({ start_date: '2026-11-10', end_date: '2026-11-12', label: 'Trip' });
  });
  it('turns a blank label into null', () => {
    expect(validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-10', label: '   ' }).label).toBeNull();
    expect(validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-10' }).label).toBeNull();
  });
  it('rejects invalid dates', () => {
    expect(() => validateBreakInput({ startDate: '2026-02-31', endDate: '2026-03-01' })).toThrow(/date/i);
    expect(() => validateBreakInput({ startDate: '2026-11-10', endDate: 'soon' })).toThrow(/date/i);
  });
  it('rejects end before start', () => {
    expect(() => validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-09' })).toThrow(/on or after/i);
  });
  it('allows exactly 366 days and rejects 367', () => {
    expect(() => validateBreakInput({ startDate: '2026-01-01', endDate: '2026-12-31' })).not.toThrow();
    expect(() => validateBreakInput({ startDate: '2026-01-01', endDate: '2027-01-02' })).toThrow(/366/);
  });
  it('rejects labels over 80 characters', () => {
    expect(() => validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-10', label: 'x'.repeat(81) })).toThrow(/80/);
    expect(() => validateBreakInput({ startDate: '2026-11-10', endDate: '2026-11-10', label: 'x'.repeat(80) })).not.toThrow();
  });
});

describe('breakAwareDaysLate', () => {
  it('subtracts break days between the due date and the as-of date', () => {
    expect(breakAwareDaysLate('2026-08-10', '2026-08-15', new Set(['2026-08-12', '2026-08-13']))).toBe(3);
  });
  it('is 0 while the as-of date is itself a break day (lateness is paused)', () => {
    expect(breakAwareDaysLate('2026-08-01', '2026-08-15', new Set(['2026-08-15']))).toBe(0);
  });
  it('matches daysLate without breaks', () => {
    expect(breakAwareDaysLate('2026-08-10', '2026-08-15')).toBe(5);
  });
});
