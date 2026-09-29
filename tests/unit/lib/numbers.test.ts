import { describe, expect, it } from 'vitest';
import { parseDecimalInput, formatDecimal } from '@/lib/numbers';

describe('parseDecimalInput', () => {
  it('treats a single comma as a decimal point', () => {
    expect(parseDecimalInput('1,5')).toBe(1.5);
    expect(parseDecimalInput('2,500')).toBe(2.5);
  });

  it('parses plain integers and dot decimals', () => {
    expect(parseDecimalInput('2500')).toBe(2500);
    expect(parseDecimalInput('.5')).toBe(0.5);
    expect(parseDecimalInput('0')).toBe(0);
  });

  it('rounds to two decimal places', () => {
    expect(parseDecimalInput('1.006')).toBe(1.01);
  });

  it('rejects multiple separators and non-numeric input', () => {
    expect(parseDecimalInput('1,2,3')).toBeNull();
    expect(parseDecimalInput('1.2.3')).toBeNull();
    expect(parseDecimalInput('1.2,3')).toBeNull();
    expect(parseDecimalInput('-')).toBeNull();
    expect(parseDecimalInput('abc')).toBeNull();
    expect(parseDecimalInput('')).toBeNull();
  });
});

describe('formatDecimal', () => {
  it('drops trailing zeros', () => {
    expect(formatDecimal(1.5)).toBe('1.5');
    expect(formatDecimal(2)).toBe('2');
    expect(formatDecimal(0.25)).toBe('0.25');
    expect(formatDecimal(2.5)).toBe('2.5');
  });
});
