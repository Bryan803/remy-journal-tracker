import { describe, expect, it } from 'vitest';
import { ENTRY_NOTE_MAX_LENGTH, normalizeEntryNote } from '@/lib/entry-notes';

describe('normalizeEntryNote', () => {
  it('trims notes and converts blank notes to null', () => {
    expect(normalizeEntryNote('  useful context  ')).toBe('useful context');
    expect(normalizeEntryNote('   ')).toBeNull();
  });

  it('rejects notes over the limit', () => {
    expect(() => normalizeEntryNote('a'.repeat(ENTRY_NOTE_MAX_LENGTH + 1))).toThrow('600 characters or fewer');
  });
});
