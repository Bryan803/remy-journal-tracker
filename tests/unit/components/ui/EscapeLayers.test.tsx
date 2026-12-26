import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';

const parents = {
  Modal: (onClose: () => void, children: ReactNode) => <Modal isOpen onClose={onClose} title="Parent">{children}</Modal>,
  Sheet: (onClose: () => void, children: ReactNode) => <Sheet title="Parent" onClose={onClose}>{children}</Sheet>,
};

describe.each(Object.entries(parents))('Escape inside a %s', (_name, parent) => {
  it('closes an open Select list first, then the dialog', () => {
    const onClose = vi.fn();
    render(parent(onClose, <Select aria-label="Format" defaultValue="a"><option value="a">Alpha</option><option value="b">Beta</option></Select>));
    const control = screen.getByRole('combobox', { name: 'Format' });
    fireEvent.click(control);
    fireEvent.keyDown(control, { key: 'Escape' });
    expect(control).toHaveAttribute('aria-expanded', 'false');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(control, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes an open action menu first, then the dialog', () => {
    const onClose = vi.fn();
    render(parent(onClose, <ActionMenu items={[{ label: 'Rename' }]} />));
    const button = screen.getByRole('button', { name: 'More actions' });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it('closes only a confirmation opened over a sheet, then the sheet', () => {
  const onClose = vi.fn();
  function Harness() {
    const [confirming, setConfirming] = useState(false);
    return (
      <Sheet title="Parent" onClose={onClose}>
        <button type="button" onClick={() => setConfirming(true)}>Remove</button>
        <ConfirmModal open={confirming} title="Remove it?" onConfirm={() => {}} onClose={() => setConfirming(false)}>Sure?</ConfirmModal>
      </Sheet>
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Remove it?' })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Remove' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
