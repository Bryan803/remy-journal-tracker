import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockScroll } from '@/lib/ui/scroll-lock';

describe('lockScroll', () => {
  let scrollTo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.removeAttribute('style');
  });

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

  it('fixes the body in place at the current scroll offset so iOS cannot scroll the page behind', () => {
    window.scrollY = 640;
    const unlock = lockScroll();
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-640px');
    expect(document.body.style.width).toBe('100%');
    unlock();
  });

  it('keeps the body fixed until the final unlock, then restores styles and scroll position instantly', () => {
    window.scrollY = 640;
    document.body.style.position = 'relative';
    const a = lockScroll();
    window.scrollY = 0; // A fixed body reports no window scroll.
    const b = lockScroll();
    expect(document.body.style.top).toBe('-640px');

    a();
    expect(document.body.style.position).toBe('fixed');
    expect(scrollTo).not.toHaveBeenCalled();

    b();
    expect(document.body.style.position).toBe('relative');
    expect(document.body.style.top).toBe('');
    expect(document.body.style.width).toBe('');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
  });

  describe('after navigation', () => {
    const startUrl = window.location.href;
    afterEach(() => { window.history.replaceState(null, '', startUrl); });

    it('does not restore the old scroll offset onto a new route', () => {
      window.history.replaceState(null, '', '/habits/1');
      window.scrollY = 640;
      const unlock = lockScroll();
      window.history.replaceState(null, '', '/habits');
      unlock();
      expect(document.body.style.position).toBe('');
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('still restores the offset when only the query changes (sheets that own a ?param)', () => {
      window.history.replaceState(null, '', '/notes?note=n1');
      window.scrollY = 640;
      const unlock = lockScroll();
      window.history.replaceState(null, '', '/notes');
      unlock();
      expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
    });
  });
});
