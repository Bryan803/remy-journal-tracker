export const ENTRY_NOTE_MAX_LENGTH = 600;

export function normalizeEntryNote(value: string): string | null {
  const note = value.trim();
  if (note.length > ENTRY_NOTE_MAX_LENGTH) throw new Error(`Entry notes must be ${ENTRY_NOTE_MAX_LENGTH} characters or fewer.`);
  return note || null;
}
