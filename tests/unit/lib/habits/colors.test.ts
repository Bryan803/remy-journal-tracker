import { describe, it, expect } from 'vitest';
import {
  getCompletionColor,
  getCompletionColorClass,
  COMPLETION_COLORS,
} from '@/lib/habits/colors';

describe('getCompletionColor', () => {
  it('returns null when percentage is null (no habits scheduled)', () => {
    expect(getCompletionColor(null)).toBeNull();
  });

  it('returns green (#22c55e) for 100% completion', () => {
    expect(getCompletionColor(100)).toBe(COMPLETION_COLORS.FULL);
    expect(getCompletionColor(100)).toBe('#22c55e');
  });

  it('returns lime (#84cc16) for 75-99% completion', () => {
    expect(getCompletionColor(99)).toBe(COMPLETION_COLORS.HIGH);
    expect(getCompletionColor(75)).toBe(COMPLETION_COLORS.HIGH);
    expect(getCompletionColor(75)).toBe('#84cc16');
  });

  it('returns yellow (#eab308) for 50-74% completion', () => {
    expect(getCompletionColor(74)).toBe(COMPLETION_COLORS.MEDIUM);
    expect(getCompletionColor(50)).toBe(COMPLETION_COLORS.MEDIUM);
    expect(getCompletionColor(50)).toBe('#eab308');
  });

  it('returns orange (#f97316) for 25-49% completion', () => {
    expect(getCompletionColor(49)).toBe(COMPLETION_COLORS.LOW);
    expect(getCompletionColor(25)).toBe(COMPLETION_COLORS.LOW);
    expect(getCompletionColor(25)).toBe('#f97316');
  });

  it('returns red (#ef4444) for 1-24% completion', () => {
    expect(getCompletionColor(24)).toBe(COMPLETION_COLORS.MINIMAL);
    expect(getCompletionColor(10)).toBe(COMPLETION_COLORS.MINIMAL);
    expect(getCompletionColor(1)).toBe(COMPLETION_COLORS.MINIMAL);
    expect(getCompletionColor(10)).toBe('#ef4444');
  });

  it('returns gray (#6b7280) for 0% completion (has habits but none done)', () => {
    expect(getCompletionColor(0)).toBe(COMPLETION_COLORS.NONE);
    expect(getCompletionColor(0)).toBe('#6b7280');
  });
});

describe('getCompletionColorClass', () => {
  it('returns empty string for null percentage', () => {
    expect(getCompletionColorClass(null)).toBe('');
  });

  it('returns bg-green-500 for 100% completion', () => {
    expect(getCompletionColorClass(100)).toBe('bg-green-500');
  });

  it('returns bg-lime-500 for 75-99% completion', () => {
    expect(getCompletionColorClass(99)).toBe('bg-lime-500');
    expect(getCompletionColorClass(75)).toBe('bg-lime-500');
  });

  it('returns bg-yellow-500 for 50-74% completion', () => {
    expect(getCompletionColorClass(74)).toBe('bg-yellow-500');
    expect(getCompletionColorClass(50)).toBe('bg-yellow-500');
  });

  it('returns bg-orange-500 for 25-49% completion', () => {
    expect(getCompletionColorClass(49)).toBe('bg-orange-500');
    expect(getCompletionColorClass(25)).toBe('bg-orange-500');
  });

  it('returns bg-red-500 for 1-24% completion', () => {
    expect(getCompletionColorClass(24)).toBe('bg-red-500');
    expect(getCompletionColorClass(1)).toBe('bg-red-500');
  });

  it('returns bg-gray-500 for 0% completion', () => {
    expect(getCompletionColorClass(0)).toBe('bg-gray-500');
  });
});
