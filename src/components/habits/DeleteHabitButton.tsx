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
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="min-h-11 px-3 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:text-red-300 dark:hover:bg-red-900/20 transition-colors"
      >
        Delete
      </button>

      <Modal
        isOpen={isOpen}
        onClose={() => !isPending && setIsOpen(false)}
        title="Delete habit?"
        size="sm"
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Delete <span className="font-semibold">{habitName}</span>? This cannot
          be undone.
        </p>
        {error && (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <ModalFooter className="flex-col-reverse sm:flex-row">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setIsOpen(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleDelete}
            isLoading={isPending}
          >
            Delete habit
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
