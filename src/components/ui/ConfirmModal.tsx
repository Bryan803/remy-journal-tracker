'use client';

import { useId, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import { Modal, ModalFooter } from './Modal';

interface ConfirmModalProps {
  /** Open when non-null; the value is passed back to onConfirm so callers can key off the target. */
  open: boolean;
  title: string;
  /** Body copy — a string or richer nodes (e.g. a bolded item name). */
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * ConfirmModal — the one styled "are you sure?" dialog for destructive actions (plan rule 1:
 * destructive actions confirm in a Modal, danger button left of Cancel). Replaces ad-hoc
 * `window.confirm` calls so confirmations match the app's theme and a11y.
 */
export function ConfirmModal({
  open,
  title,
  children,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  pending = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const bodyId = useId();
  // Focus lands on Cancel first, so an accidental Enter never confirms a destructive action.
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal isOpen={open} onClose={() => !pending && onClose()} title={title} size="sm" initialFocusRef={cancelRef} describedById={bodyId}>
      <div id={bodyId} className="text-sm leading-6 text-[var(--muted-foreground)]">{children}</div>
      <ModalFooter
        danger={
          <Button type="button" variant="danger" onClick={onConfirm} isLoading={pending}>
            {confirmLabel}
          </Button>
        }
      >
        <Button ref={cancelRef} type="button" variant="secondary" onClick={onClose} disabled={pending}>
          {cancelLabel}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
