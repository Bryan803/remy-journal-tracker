import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

describe('ConfirmModal', () => {
  it('is hidden when closed and shown with its title + body when open', () => {
    const { rerender } = render(
      <ConfirmModal open={false} title="Delete task?" onConfirm={vi.fn()} onClose={vi.fn()}>
        Delete <span>Buy milk</span>?
      </ConfirmModal>
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(
      <ConfirmModal open title="Delete task?" onConfirm={vi.fn()} onClose={vi.fn()}>
        Delete <span>Buy milk</span>?
      </ConfirmModal>
    );
    expect(screen.getByRole('dialog', { name: 'Delete task?' })).toHaveTextContent('Delete Buy milk?');
  });

  it('fires onConfirm from the danger button and onClose from Cancel', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmModal open title="Delete calendar?" confirmLabel="Delete" onConfirm={onConfirm} onClose={onClose}>
        Delete it?
      </ConfirmModal>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables Cancel while pending so a delete in flight cannot be dismissed', () => {
    render(
      <ConfirmModal open pending title="Delete task?" onConfirm={vi.fn()} onClose={vi.fn()}>
        Delete it?
      </ConfirmModal>
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
