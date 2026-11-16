import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet } from '@/components/ui/Sheet';

class FakeViewport extends EventTarget {
  constructor(public height: number, public offsetTop = 0) { super(); }
}

function installViewport(vv: FakeViewport | undefined) {
  Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: vv });
}

/** jsdom has no matchMedia; phone (< lg) unless told otherwise. */
function setDesktop(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
}

function Harness({ onClose = vi.fn(), dismissible, withFallback = false }: { onClose?: () => void; dismissible?: boolean; withFallback?: boolean }) {
  const [open, setOpen] = useState(false);
  const [showOpener, setShowOpener] = useState(true);
  const fallbackRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {showOpener && <button type="button" onClick={() => setOpen(true)}>Open</button>}
      <button type="button" ref={fallbackRef}>Fallback</button>
      <input aria-label="Outside" />
      {open && (
        <Sheet
          title="Edit thing"
          onClose={() => { onClose(); setOpen(false); }}
          dismissible={dismissible}
          fallbackFocus={withFallback ? fallbackRef : undefined}
          footer={<button type="button">Save</button>}
        >
          <input aria-label="Name" />
          <textarea aria-label="Details" />
          <button type="button" onClick={() => { setShowOpener(false); setOpen(false); }}>Remove opener</button>
        </Sheet>
      )}
    </>
  );
}

function openSheet() {
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('Sheet', () => {
  const originalInnerHeight = window.innerHeight;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    installViewport(undefined);
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
  });

  it('renders the title and children in a modal dialog', () => {
    render(<Harness />);
    openSheet();
    const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: 'Edit thing' })).toBeInTheDocument();
    expect(dialog).toContainElement(screen.getByRole('textbox', { name: 'Name' }));
    expect(dialog).toContainElement(screen.getByRole('button', { name: 'Save' }));
    expect(dialog.parentElement).toBe(document.body);
  });

  it('moves focus into the sheet on open', () => {
    render(<Harness />);
    openSheet();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
  });

  it('locks page scroll before focusing the first field', () => {
    let positionAtFocus: string | null = null;
    const { unmount } = render(
      <Sheet title="Edit thing" onClose={() => {}}>
        <input aria-label="Name" onFocus={() => { positionAtFocus = document.body.style.position; }} />
      </Sheet>,
    );
    expect(positionAtFocus).toBe('fixed');
    unmount();
  });

  it('focuses initialFocusRef on open when given', () => {
    function WithInitial() {
      const ref = useRef<HTMLTextAreaElement>(null);
      return (
        <Sheet title="Edit thing" onClose={() => {}} initialFocusRef={ref}>
          <input aria-label="Name" />
          <textarea ref={ref} aria-label="Details" />
        </Sheet>
      );
    }
    render(<WithInitial />);
    expect(screen.getByRole('textbox', { name: 'Details' })).toHaveFocus();
  });

  it('Escape calls onClose', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    openSheet();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a scrim click calls onClose', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    openSheet();
    fireEvent.click(screen.getByTestId('sheet-scrim'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the Close button calls onClose', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dismissible={false} suppresses Escape and the scrim click', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} dismissible={false} />);
    openSheet();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('sheet-scrim'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toBeInTheDocument();
  });

  it('Tab wraps from the last control to the first, and Shift+Tab back', () => {
    render(<Harness />);
    openSheet();
    const close = screen.getByRole('button', { name: 'Close' });
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(save).toHaveFocus();
  });

  it('pulls focus back when it lands behind the sheet', () => {
    render(<Harness />);
    openSheet();
    act(() => { screen.getByRole('textbox', { name: 'Outside' }).focus(); });
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toContainElement(document.activeElement as HTMLElement);
  });

  it('leaves focus alone inside another dialog layered above', () => {
    render(
      <>
        <Sheet title="Edit thing" onClose={() => {}}><input aria-label="Name" /></Sheet>
        <div role="dialog" aria-label="Confirm"><button type="button">Cancel</button></div>
      </>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    act(() => { cancel.focus(); });
    expect(cancel).toHaveFocus();
  });

  it('returns focus to the opener on unmount', () => {
    render(<Harness />);
    const opener = openSheet();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(opener).toHaveFocus();
  });

  it('returns focus to fallbackFocus when the opener is gone', () => {
    render(<Harness withFallback />);
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Remove opener' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Fallback' })).toHaveFocus();
  });

  describe('with the on-screen keyboard open', () => {
    beforeEach(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
      installViewport(new FakeViewport(450, 0));
    });

    it('lifts the panel above the keyboard and caps it to the visible height', () => {
      render(<Harness />);
      openSheet();
      const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
      expect(dialog.style.bottom).toBe('350px');
      expect(dialog.style.maxHeight).toBe('434px');
    });

    it('follows the keyboard closing again', () => {
      const vv = new FakeViewport(450, 0);
      installViewport(vv);
      render(<Harness />);
      openSheet();
      const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
      act(() => {
        vv.height = 800;
        vv.dispatchEvent(new Event('resize'));
      });
      expect(dialog.style.bottom).toBe('0px');
      expect(dialog.style.maxHeight).toBe('');
    });

    it('ignores the inset at lg, where the sheet is a side drawer', () => {
      setDesktop(true);
      render(<Harness />);
      openSheet();
      const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
      expect(dialog.style.bottom).toBe('');
      expect(dialog.style.maxHeight).toBe('');
    });

    it('scrolls a focused field in the body into view', () => {
      render(<Harness />);
      openSheet();
      const body = screen.getByTestId('sheet-body');
      const details = screen.getByRole('textbox', { name: 'Details' });
      vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(rect(100, 300));
      vi.spyOn(details, 'getBoundingClientRect').mockReturnValue(rect(360, 400));
      let scrollTop = 0;
      Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } });
      act(() => { details.focus(); });
      expect(scrollTop).toBe(116);
    });

    it('re-reveals the focused field when the inset changes', () => {
      const vv = new FakeViewport(800, 0);
      installViewport(vv);
      render(<Harness />);
      openSheet();
      const body = screen.getByTestId('sheet-body');
      const name = screen.getByRole('textbox', { name: 'Name' });
      expect(name).toHaveFocus();
      vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(rect(100, 300));
      vi.spyOn(name, 'getBoundingClientRect').mockReturnValue(rect(360, 400));
      let scrollTop = 0;
      Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } });
      act(() => {
        vv.height = 450;
        vv.dispatchEvent(new Event('resize'));
      });
      expect(scrollTop).toBe(116);
    });
  });
});
