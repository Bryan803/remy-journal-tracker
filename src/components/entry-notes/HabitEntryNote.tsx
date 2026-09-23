'use client';

import type { HabitCompletion } from '@/types/database';
import { updateHabitCompletionNote } from '@/lib/habits/completions';
import { EntryNoteEditor } from './EntryNoteEditor';

export function HabitEntryNote({ habitId, habitName, dateKey, completion, onUpdate }: { habitId: string; habitName: string; dateKey: string; completion: HabitCompletion | null; onUpdate?: (completion: HabitCompletion) => void }) {
  return <EntryNoteEditor label={habitName} initialNote={completion?.note} onSave={async (note) => {
    const result = await updateHabitCompletionNote(habitId, dateKey, note);
    if (result.error || !result.data) throw result.error ?? new Error('Could not save note.');
    onUpdate?.(result.data);
    return result.data.note ?? null;
  }} />;
}
