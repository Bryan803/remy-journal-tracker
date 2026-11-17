import { describe, expect, it } from 'vitest';
import { dayTaskNameFrom } from '@/lib/day-tasks/validation';

describe('dayTaskNameFrom', () => {
  it('keeps a name of 80 characters or fewer as it is', () => {
    expect(dayTaskNameFrom('Write report')).toBe('Write report');
    expect(dayTaskNameFrom('x'.repeat(80))).toBe('x'.repeat(80));
  });

  it('cuts a longer name to 80 characters ending in an ellipsis', () => {
    const short = dayTaskNameFrom('y'.repeat(200));
    expect(short).toHaveLength(80);
    expect(short).toBe(`${'y'.repeat(79)}…`);
  });

  it('drops trailing whitespace before the ellipsis', () => {
    const name = `${'a'.repeat(76)}   ${'b'.repeat(20)}`;
    expect(dayTaskNameFrom(name)).toBe(`${'a'.repeat(76)}…`);
  });

  it('never splits an emoji at the cut', () => {
    const name = `${'a'.repeat(78)}😀${'b'.repeat(10)}`;
    const short = dayTaskNameFrom(name);
    expect(short).toBe(`${'a'.repeat(78)}…`);
    expect(short.length).toBeLessThanOrEqual(80);
  });
});
