import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteNote, getNotes, saveNote, setNotePinned, setNoteStatus, updateNoteContent } from '@/actions/notes';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const from = vi.fn();
let user: { id: string } | null = { id: 'user-1' };
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user }, error: null }) }, from }),
}));

function mutation(result: unknown = { data: { id: 'n' }, error: null }) {
  const eq2 = vi.fn(() => ({ select: () => ({ single: async () => result }), then: (r: (v: unknown) => void) => r(result) }));
  const eq1 = vi.fn(() => ({ eq: eq2 }));
  const insert = vi.fn(() => ({ select: () => ({ single: async () => result }) }));
  const update = vi.fn<(values: unknown) => { eq: typeof eq1 }>(() => ({ eq: eq1 }));
  from.mockImplementation(() => ({ insert, update }));
  return { insert, update, eq1, eq2 };
}

const base = { title: 'T', body: 'B', type: 'regular' as const };

describe('notes actions', () => {
  beforeEach(() => {
    from.mockReset();
    user = { id: 'user-1' };
  });

  it('saveNote rejects title >200', async () => {
    const r = await saveNote({ ...base, title: 'x'.repeat(201) });
    expect(r.data).toBeNull();
    expect(r.error?.message).toMatch(/title/i);
    expect(from).not.toHaveBeenCalled();
  });

  it('saveNote rejects body >20000', async () => {
    const r = await saveNote({ ...base, body: 'x'.repeat(20001) });
    expect(r.error?.message).toMatch(/body/i);
    expect(from).not.toHaveBeenCalled();
  });

  it('saveNote ignores unknown fields', async () => {
    const m = mutation();
    await saveNote({ ...base, id: 'evil', user_id: 'other', is_completed: true } as never);
    expect(m.insert).toHaveBeenCalledWith({
      title: 'T', body: 'B', type: 'regular', reminder_at: null, is_pinned: false, is_private: false, user_id: 'user-1',
    });
    const u = mutation();
    await saveNote({ ...base, user_id: 'other' } as never, 'n1');
    expect(u.update).toHaveBeenCalledWith({
      title: 'T', body: 'B', type: 'regular', reminder_at: null,
    });
    expect(u.eq1).toHaveBeenCalledWith('id', 'n1');
    expect(u.eq2).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('update without is_pinned does not write is_pinned', async () => {
    const m = mutation();
    await saveNote({ ...base, is_private: true }, 'n1');
    const payload = m.update.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('is_pinned');
    expect(payload.is_private).toBe(true);
  });

  it('update without is_private does not write is_private', async () => {
    const m = mutation();
    await saveNote({ ...base, is_pinned: true }, 'n1');
    const payload = m.update.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('is_private');
    expect(payload.is_pinned).toBe(true);
  });

  it('saveNote clears reminder_at for regular notes', async () => {
    const m = mutation();
    await saveNote({ ...base, reminder_at: '2026-11-15T10:00:00Z' });
    expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ reminder_at: null }));
  });

  it('saveNote rejects invalid reminder_at for reminders', async () => {
    const r = await saveNote({ ...base, type: 'reminder', reminder_at: 'garbage' });
    expect(r.error?.message).toMatch(/reminder/i);
    expect(from).not.toHaveBeenCalled();
  });

  it('setNotePinned toggles', async () => {
    const m = mutation({ error: null });
    await setNotePinned('n1', true);
    expect(m.update).toHaveBeenCalledWith({ is_pinned: true });
    expect(m.eq1).toHaveBeenCalledWith('id', 'n1');
    expect(m.eq2).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('updateNoteContent writes only title/body, owner-scoped, and trims the title', async () => {
    const m = mutation({ data: { id: 'n1', title: 'Soup', body: 'Leek' }, error: null });
    const r = await updateNoteContent('n1', { title: '  Soup  ', body: 'Leek', is_private: true, user_id: 'x' } as never);
    expect(m.update).toHaveBeenCalledWith({ title: 'Soup', body: 'Leek' });
    expect(m.eq1).toHaveBeenCalledWith('id', 'n1');
    expect(m.eq2).toHaveBeenCalledWith('user_id', 'user-1');
    expect(r.error).toBeNull();
  });

  it('updateNoteContent supports a body-only partial update', async () => {
    const m = mutation();
    await updateNoteContent('n1', { body: 'Only body' });
    expect(m.update).toHaveBeenCalledWith({ body: 'Only body' });
  });

  it('updateNoteContent rejects empty title / title >200 / unauthenticated', async () => {
    expect((await updateNoteContent('n1', { title: '   ', body: 'B' })).error?.message).toMatch(/title/i);
    expect((await updateNoteContent('n1', { title: 'x'.repeat(201) })).error?.message).toMatch(/title/i);
    expect((await updateNoteContent('n1', { body: 'x'.repeat(20001) })).error?.message).toMatch(/body/i);
    expect((await updateNoteContent('n1', {})).error?.message).toMatch(/nothing/i);
    expect(from).not.toHaveBeenCalled();
    user = null;
    expect((await updateNoteContent('n1', { title: 'T' })).error?.message).toBe('Unauthorized');
    expect(from).not.toHaveBeenCalled();
  });

  it('returns Unauthorized when signed out', async () => {
    user = null;
    expect((await getNotes()).error?.message).toBe('Unauthorized');
    expect((await saveNote(base)).error?.message).toBe('Unauthorized');
    expect((await setNoteStatus('n', 'completed')).error?.message).toBe('Unauthorized');
    expect((await setNotePinned('n', true)).error?.message).toBe('Unauthorized');
    expect((await deleteNote('n')).error?.message).toBe('Unauthorized');
    expect(from).not.toHaveBeenCalled();
  });
});
