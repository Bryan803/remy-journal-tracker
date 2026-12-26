'use client';

import { useState, useTransition } from 'react';
import { setHabitsArchived } from '@/actions/habits';
import { Button, ConfirmModal, type ButtonSize } from '@/components/ui';

interface ArchiveHabitButtonProps {
  habitId: string;
  habitName: string;
  archived: boolean;
  size?: ButtonSize;
}

/** Archives a habit after a confirmation, or restores an archived one. The page stays open and shows the new state. */
export function ArchiveHabitButton({ habitId, habitName, archived, size }: ArchiveHabitButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const save = () => {
    setError(null);
    startTransition(async () => {
      let message: string | null;
      try {
        message = (await setHabitsArchived([habitId], !archived)).error?.message ?? null;
      } catch {
        message = `Unable to ${archived ? 'restore' : 'archive'} this habit. Please try again.`;
      }
      // Part of the transition: the dialog closes once the button is usable again, so focus can return to it.
      startTransition(() => { setError(message); setConfirming(false); });
    });
  };

  return (
    <>
      <Button type="button" variant="secondary" size={size} onClick={archived ? save : () => setConfirming(true)} isLoading={isPending}>
        {archived ? 'Restore' : 'Archive'}
      </Button>
      {error && <p role="alert" className="w-full text-sm text-[var(--danger)]">{error}</p>}
      <ConfirmModal open={confirming} title="Archive habit?" confirmLabel="Archive habit" pending={isPending} onConfirm={save} onClose={() => setConfirming(false)}>
        Archive <strong className="text-[var(--foreground)]">{habitName}</strong>? It leaves Home, the planner, reminders, and statistics. Its history is kept, and you can restore it any time.
      </ConfirmModal>
    </>
  );
}
