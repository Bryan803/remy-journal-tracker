'use client';

import { useState } from 'react';
import type { HabitCompletion } from '@/types/database';
import { updateHabitCompletionNote } from '@/lib/habits/completions';
import { EntryNoteEditor } from './EntryNoteEditor';
import { NoteToggle } from './EntryCardHeader';

/**
 * Backward-compatible habit note control: renders the "✎ Note" toggle and the controlled editor
 * together. Card layouts that own the header (S6/Task 11) can instead compose `NoteToggle` +
 * `EntryNoteEditor` directly and pass their own open state.
 */
export function HabitEntryNote({ habitId, habitName, dateKey, completion, onUpdate }: { habitId: string; habitName: string; dateKey: string; completion: HabitCompletion | null; onUpdate?: (completion: HabitCompletion) => void }) {
  const [open, setOpen] = useState(false);
  const save = async (note: string) => {
    const result = await updateHabitCompletionNote(habitId, dateKey, note);
    if (result.error || !result.data) throw result.error ?? new Error('Could not save note.');
    onUpdate?.(result.data);
    return result.data.note ?? null;
  };
  return <div>
    <NoteToggle hasNote={Boolean(completion?.note)} open={open} onToggle={() => setOpen((value) => !value)} />
    <EntryNoteEditor label={habitName} initialNote={completion?.note} open={open} onSave={save} />
  </div>;
}
