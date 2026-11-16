import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

function Harness({ onClose = vi.fn() }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <Modal isOpen={open} onClose={() => { onClose(); setOpen(false); }} title="Edit thing">
        <input aria-label="Name" />
        <button type="button">Save</button>
      </Modal>
    </>
  );
}

describe('Modal focus management', () => {
  afterEach(() => { document.body.style.overflow = ''; });

  it('moves focus into the dialog on open and returns it to the opener on close', () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('traps Tab inside the dialog', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const close = screen.getByRole('button', { name: 'Close modal' });
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(save).toHaveFocus();
  });

  it('gives each dialog a unique heading id', () => {
    render(
      <>
        <Modal isOpen onClose={vi.fn()} title="First">x</Modal>
        <Modal isOpen onClose={vi.fn()} title="Second">y</Modal>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'First' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Second' })).toBeInTheDocument();
  });

  it('restores the previous body overflow instead of unsetting it', () => {
    document.body.style.overflow = 'hidden';
    const { rerender } = render(<Modal isOpen onClose={vi.fn()} title="Over a sheet">x</Modal>);
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<Modal isOpen={false} onClose={vi.fn()} title="Over a sheet">x</Modal>);
    expect(document.body.style.overflow).toBe('hidden');
    document.body.style.overflow = '';
    rerender(<Modal isOpen onClose={vi.fn()} title="Plain">x</Modal>);
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<Modal isOpen={false} onClose={vi.fn()} title="Plain">x</Modal>);
    expect(document.body.style.overflow).toBe('');
  });

  it('Escape closes only the topmost dialog', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <>
        <Modal isOpen onClose={outer} title="Outer">x</Modal>
        <Modal isOpen onClose={inner} title="Inner">y</Modal>
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('returns focus to the real opener when a child input uses autoFocus', () => {
    function AutoHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open</button>
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Auto">
            <input aria-label="Auto name" autoFocus />
          </Modal>
        </>
      );
    }
    render(<AutoHarness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('textbox', { name: 'Auto name' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('does not steal focus back when the parent re-renders with a new onClose', () => {
    const { rerender } = render(<Modal isOpen onClose={() => undefined} title="T"><input aria-label="A" /><input aria-label="B" /></Modal>);
    screen.getByRole('textbox', { name: 'B' }).focus();
    rerender(<Modal isOpen onClose={() => undefined} title="T"><input aria-label="A" /><input aria-label="B" /></Modal>);
    expect(screen.getByRole('textbox', { name: 'B' })).toHaveFocus();
  });
});

describe('ConfirmModal focus and description', () => {
  it('focuses Cancel first and describes the dialog with its body', () => {
    render(
      <ConfirmModal open title="Delete note?" onConfirm={vi.fn()} onClose={vi.fn()}>
        It will be removed for good.
      </ConfirmModal>,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Delete note?' })).toHaveAccessibleDescription('It will be removed for good.');
  });
});

describe('Modal keyboard awareness', () => {
  const realVV = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const realRaf = window.requestAnimationFrame;
  const realInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

  function mockViewport(height: number) {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: { height, offsetTop: 0, addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1; }) as typeof window.requestAnimationFrame;
  }

  afterEach(() => {
    if (realVV) Object.defineProperty(window, 'visualViewport', realVV);
    else delete (window as unknown as Record<string, unknown>).visualViewport;
    if (realInnerHeight) Object.defineProperty(window, 'innerHeight', realInnerHeight);
    else delete (window as unknown as Record<string, unknown>).innerHeight;
    window.requestAnimationFrame = realRaf;
    document.body.style.overflow = '';
  });

  it('aligns the panel to the bottom while the keyboard is open so its top stays visible', () => {
    mockViewport(450);
    render(<Modal isOpen onClose={vi.fn()} title="T"><input aria-label="Name" /></Modal>);
    expect(screen.getByRole('dialog').parentElement).toHaveStyle({ alignItems: 'flex-end' });
  });

  it('keeps the responsive alignment classes in charge without a keyboard', () => {
    render(<Modal isOpen onClose={vi.fn()} title="T">x</Modal>);
    const wrapper = screen.getByRole('dialog').parentElement!;
    expect(wrapper.style.alignItems).toBe('');
    expect(wrapper.className).toContain('sm:items-center');
  });

  it('pads the wrapper above the keyboard and caps the panel height to the visible area', () => {
    mockViewport(450);
    render(<Modal isOpen onClose={vi.fn()} title="T"><input aria-label="Name" /></Modal>);
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toHaveStyle({ paddingBottom: 'calc(1rem + 350px)' });
    expect(dialog).toHaveStyle({ maxHeight: '418px' });
  });

  it('keeps the default classes and no inline sizing without a visual viewport', () => {
    render(<Modal isOpen onClose={vi.fn()} title="T">x</Modal>);
    const dialog = screen.getByRole('dialog');
    expect(dialog.style.maxHeight).toBe('');
    expect(dialog.parentElement?.style.paddingBottom).toBe('');
    expect(dialog.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(dialog.parentElement?.className).toContain('env(safe-area-inset-bottom)');
  });

  it('reveals a focused field inside the panel', () => {
    mockViewport(450);
    render(<Modal isOpen onClose={vi.fn()} title="T"><input aria-label="Name" /><input aria-label="Other" /></Modal>);
    const dialog = screen.getByRole('dialog');
    dialog.getBoundingClientRect = () => ({ top: 0, bottom: 400, left: 0, right: 300, width: 300, height: 400, x: 0, y: 0, toJSON() {} });
    const other = screen.getByRole('textbox', { name: 'Other' });
    other.getBoundingClientRect = () => ({ top: 380, bottom: 420, left: 0, right: 300, width: 300, height: 40, x: 0, y: 380, toJSON() {} });
    dialog.scrollTop = 0;
    fireEvent.focusIn(other);
    expect(dialog.scrollTop).toBe(36);
  });
});
