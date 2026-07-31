import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotesBoard } from '@/components/notes/NotesBoard';
import { saveNote, setNoteStatus } from '@/actions/notes';
import type { Note } from '@/types/database';

const navigation = vi.hoisted(() => ({
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
}));

vi.mock('@/actions/notes', () => ({
  saveNote: vi.fn(),
  setNoteStatus: vi.fn(),
  deleteNote: vi.fn(),
}));

const activeNote: Note = {
  id: 'note-1',
  user_id: 'user-1',
  title: 'Read slowly',
  body: 'A chapter before bed',
  type: 'reminder',
  reminder_at: '2026-07-31T14:30:00.000Z',
  is_pinned: false,
  is_completed: false,
  is_dismissed: false,
  is_private: false,
  created_at: '2026-07-31T00:00:00.000Z',
  updated_at: '2026-07-31T00:00:00.000Z',
};

describe('NotesBoard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves a completed note into the completed section', async () => {
    vi.mocked(setNoteStatus).mockResolvedValue({ error: null });

    render(<NotesBoard initialNotes={[activeNote]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));

    await waitFor(() =>
      expect(setNoteStatus).toHaveBeenCalledWith('note-1', 'completed')
    );
    expect(
      await screen.findByRole('button', { name: 'Restore to active' })
    ).toBeInTheDocument();
  });

  it('does not leave a newly created private note in the public list', async () => {
    vi.mocked(saveNote).mockResolvedValue({
      data: {
        ...activeNote,
        id: 'private-note',
        title: 'For me',
        type: 'regular',
        reminder_at: null,
        is_private: true,
      },
      error: null,
    });

    render(<NotesBoard initialNotes={[]} />);
    fireEvent.change(screen.getByPlaceholderText('Note title'), {
      target: { value: 'For me' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /private note/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));

    expect(
      await screen.findByText(
        'Private note saved. You can find it in Private.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'For me' })).not.toBeInTheDocument();
  });
});
