import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealFocused, useKeyboardInset } from '@/lib/ui/keyboard-inset';

class FakeViewport extends EventTarget {
  constructor(public height: number, public offsetTop = 0) { super(); }
}

function installViewport(vv: FakeViewport | undefined) {
  Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: vv });
}

describe('useKeyboardInset', () => {
  const originalInnerHeight = window.innerHeight;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    installViewport(undefined);
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
  });

  it('reports no inset and no visible height when visualViewport is missing', () => {
    installViewport(undefined);
    const { result } = renderHook(() => useKeyboardInset(true));
    expect(result.current).toEqual({ inset: 0, visibleHeight: null });
  });

  it('reports the keyboard-covered height and the visible height', () => {
    installViewport(new FakeViewport(500, 0));
    const { result } = renderHook(() => useKeyboardInset(true));
    expect(result.current).toEqual({ inset: 300, visibleHeight: 500 });
  });

  it('subtracts the visual viewport offsetTop and rounds', () => {
    installViewport(new FakeViewport(450.4, 50));
    const { result } = renderHook(() => useKeyboardInset(true));
    expect(result.current.inset).toBe(300);
  });

  it('treats a small difference (browser chrome) as no keyboard', () => {
    installViewport(new FakeViewport(760, 0));
    const { result } = renderHook(() => useKeyboardInset(true));
    expect(result.current).toEqual({ inset: 0, visibleHeight: 760 });
  });

  it('attaches no listeners while inactive', () => {
    const vv = new FakeViewport(500, 0);
    const add = vi.spyOn(vv, 'addEventListener');
    installViewport(vv);
    const { result } = renderHook(() => useKeyboardInset(false));
    expect(add).not.toHaveBeenCalled();
    expect(result.current.inset).toBe(0);
  });

  it('updates when the visual viewport resizes', () => {
    const vv = new FakeViewport(800, 0);
    installViewport(vv);
    const { result } = renderHook(() => useKeyboardInset(true));
    expect(result.current).toEqual({ inset: 0, visibleHeight: 800 });
    act(() => {
      vv.height = 480;
      vv.dispatchEvent(new Event('resize'));
    });
    expect(result.current).toEqual({ inset: 320, visibleHeight: 480 });
  });

  it('updates when the visual viewport scrolls', () => {
    const vv = new FakeViewport(500, 0);
    installViewport(vv);
    const { result } = renderHook(() => useKeyboardInset(true));
    act(() => {
      vv.offsetTop = 100;
      vv.dispatchEvent(new Event('scroll'));
    });
    expect(result.current.inset).toBe(200);
  });

  it('does not show the previous inset on the first render after reactivating', () => {
    const vv = new FakeViewport(500, 0);
    installViewport(vv);
    const renders: number[] = [];
    const { rerender } = renderHook(({ active }) => {
      const value = useKeyboardInset(active);
      renders.push(value.inset);
      return value;
    }, { initialProps: { active: true } });
    expect(renders.at(-1)).toBe(300);
    rerender({ active: false });
    vv.height = 800; // Keyboard closed while inactive.
    // Hold the rAF measurement so only the activation render is observed.
    vi.stubGlobal('requestAnimationFrame', () => 1);
    renders.length = 0;
    rerender({ active: true });
    expect(renders[0]).toBe(0);
  });

  it('removes its listeners on unmount', () => {
    const vv = new FakeViewport(500, 0);
    const add = vi.spyOn(vv, 'addEventListener');
    const remove = vi.spyOn(vv, 'removeEventListener');
    installViewport(vv);
    const { unmount } = renderHook(() => useKeyboardInset(true));
    expect(add.mock.calls.map((c) => c[0]).sort()).toEqual(['resize', 'scroll']);
    unmount();
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(['resize', 'scroll']);
    for (const [type, handler] of add.mock.calls) {
      expect(remove).toHaveBeenCalledWith(type, handler);
    }
  });
});

describe('revealFocused', () => {
  function rect(top: number, bottom: number): DOMRect {
    return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  }

  function setup(containerRect: DOMRect, elRect: DOMRect, scrollTop = 0) {
    const container = document.createElement('div');
    const el = document.createElement('input');
    container.appendChild(el);
    container.scrollTop = scrollTop;
    container.getBoundingClientRect = () => containerRect;
    el.getBoundingClientRect = () => elRect;
    return { container, el };
  }

  it('scrolls so the element bottom sits margin px above the container visible bottom', () => {
    const { container, el } = setup(rect(100, 400), rect(450, 490), 20);
    revealFocused(container, el, 16);
    // Needs to move up by 490 - (400 - 16) = 106.
    expect(container.scrollTop).toBe(126);
  });

  it('does nothing when the element is already visible', () => {
    const { container, el } = setup(rect(100, 400), rect(200, 240), 20);
    revealFocused(container, el, 16);
    expect(container.scrollTop).toBe(20);
  });

  it('scrolls up when the element is above the visible area', () => {
    const { container, el } = setup(rect(100, 400), rect(60, 90), 200);
    revealFocused(container, el, 16);
    // Needs to move down by (100 + 16) - 60 = 56.
    expect(container.scrollTop).toBe(144);
  });

  it('aligns the top of an element taller than the visible area instead of its bottom', () => {
    // Container shows 100..400 (268px usable with margins); a 400px textarea at 300..700.
    const { container, el } = setup(rect(100, 400), rect(300, 700), 20);
    revealFocused(container, el, 16);
    // Top goes to 100 + 16: move by 300 - 116 = 184.
    expect(container.scrollTop).toBe(204);
  });

  it('aligns the top of a tall element that starts above the visible area', () => {
    const { container, el } = setup(rect(100, 400), rect(40, 500), 200);
    revealFocused(container, el, 16);
    // Top goes to 116: move by 40 - 116 = -76.
    expect(container.scrollTop).toBe(124);
  });
});
