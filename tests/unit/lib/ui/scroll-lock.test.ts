import { afterEach, describe, expect, it } from 'vitest';
import { lockScroll } from '@/lib/ui/scroll-lock';

describe('lockScroll', () => {
  afterEach(() => { document.body.style.overflow = ''; });

  it('locks while any holder remains and restores the original value when the last unlocks', () => {
    document.body.style.overflow = 'auto';
    const a = lockScroll();
    const b = lockScroll();
    expect(document.body.style.overflow).toBe('hidden');
    // Out-of-order release (the outer holder first) must not restore early.
    a();
    expect(document.body.style.overflow).toBe('hidden');
    b();
    expect(document.body.style.overflow).toBe('auto');
  });

  it('ignores a second call to the same unlock function', () => {
    const a = lockScroll();
    const b = lockScroll();
    a();
    a();
    expect(document.body.style.overflow).toBe('hidden');
    b();
    expect(document.body.style.overflow).toBe('');
  });
});
