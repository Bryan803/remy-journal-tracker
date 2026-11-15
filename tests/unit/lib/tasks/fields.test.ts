import { describe, expect, it } from 'vitest';
import { normalizeTags, TASK_PRIORITIES } from '@/lib/tasks/fields';

describe('normalizeTags', () => {
  it('lowercases, trims, dedupes, caps at 10', () => {
    expect(normalizeTags(['  Home ', 'HOME', 'Work', '', '  '])).toEqual(['home', 'work']);
    const many = Array.from({ length: 15 }, (_, i) => `t${i}`);
    expect(normalizeTags(many)).toEqual(many.slice(0, 10));
  });

  it('splits string input on commas and semicolons', () => {
    expect(normalizeTags('Home, work;Errands ,,home')).toEqual(['home', 'work', 'errands']);
  });

  it('rejects tag >32 chars', () => {
    expect(() => normalizeTags(['x'.repeat(33)])).toThrow(/32/);
    expect(normalizeTags(['x'.repeat(32)])).toHaveLength(1);
  });

  it('exposes the priority list', () => {
    expect(TASK_PRIORITIES).toEqual(['low', 'normal', 'high']);
  });
});
