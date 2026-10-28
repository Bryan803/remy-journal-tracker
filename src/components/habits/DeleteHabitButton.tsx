'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteHabit } from '@/actions/habits';
import { Button, Modal, ModalFooter } from '@/components/ui';

interface DeleteHabitButtonProps {
  habitId: string;
  habitName: string;
}

export function DeleteHabitButton({
  habitId,
  habitName,
}: DeleteHabitButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleDelete = () => {
    setError(null);
    startTransition(async () => {
      try {
        const { error: deleteError } = await deleteHabit(habitId);
        if (deleteError) {
          setError(deleteError.message);
          return;
        }

        router.replace('/habits');
      } catch {
        setError('Unable to delete this habit. Please try again.');
      }
    });
  };

  return (
    <>
      <Button type="button" variant="danger" onClick={() => setIsOpen(true)}>
        Delete
      </Button>

      <Modal
        isOpen={isOpen}
        onClose={() => !isPending && setIsOpen(false)}
        title="Delete habit?"
        size="sm"
      >
        <p className="text-sm text-[var(--muted-foreground)]">
          Delete <span className="font-semibold text-[var(--foreground)]">{habitName}</span>? This cannot
          be undone.
        </p>
        {error && (
          <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
            {error}
          </p>
        )}
        <ModalFooter
          danger={
            <Button
              type="button"
              variant="danger"
              onClick={handleDelete}
              isLoading={isPending}
            >
              Delete habit
            </Button>
          }
        >
          <Button
            type="button"
            variant="secondary"
            onClick={() => setIsOpen(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
