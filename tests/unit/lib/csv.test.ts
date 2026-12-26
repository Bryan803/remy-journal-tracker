import { describe, expect, it } from 'vitest';
import { guardFormula, unguardFormula } from '@/lib/csv';

describe('CSV formula guard', () => {
  it.each(['=1+1', '+1', '-5 pushups', '@home', '\t=1', "'=1", "''-1"])('makes %j plain text and restores it on import', (text) => {
    expect(guardFormula(text)).toBe(`'${text}`);
    expect(unguardFormula(guardFormula(text))).toBe(text);
  });

  it.each(['Read & reflect', "Mom's call", "'quoted'", '', '5 = five'])('leaves %j alone both ways', (text) => {
    expect(guardFormula(text)).toBe(text);
    expect(unguardFormula(text)).toBe(text);
  });
});
