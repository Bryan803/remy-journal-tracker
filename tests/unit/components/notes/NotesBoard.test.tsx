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
    fireEvent.click(screen.getByText('Completed reminders · 1'));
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
    fireEvent.click(screen.getByText('Write a longer note or keep it private'));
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

  it('loads an existing note into the editor and saves the update by id', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: { ...activeNote, title: 'Read deeply' }, error: null });
    render(<NotesBoard initialNotes={[activeNote]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read slowly' }));
    const title = screen.getByPlaceholderText('Note title');
    expect(title).toHaveValue('Read slowly');
    fireEvent.change(title, { target: { value: 'Read deeply' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ title: 'Read deeply', body: 'A chapter before bed', type: 'reminder' }), 'note-1'));
    expect(await screen.findByRole('heading', { name: 'Read deeply' })).toBeInTheDocument();
  });

  it('collapses long notes and lets the user reveal the full body', () => {
    render(<NotesBoard initialNotes={[{ ...activeNote, type: 'regular', reminder_at: null, body: 'Long note '.repeat(40) }]} />);
    const body = screen.getByText(/Long note Long note/);
    expect(body).toHaveClass('line-clamp-4');
    const toggle = screen.getByRole('button', { name: 'Show more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(body).not.toHaveClass('line-clamp-4');
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('quick-adds a title with Enter and marks overdue reminders', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: { ...activeNote, id: 'quick', title: 'Quick idea', type: 'regular' }, error: null });
    render(<NotesBoard initialNotes={[activeNote]} />);
    expect(screen.getByRole('article', { name: 'Read slowly — overdue' })).toBeInTheDocument();
    expect(screen.getByText(/Overdue ·/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Quick note title' }), { target: { value: 'Quick idea' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Quick add' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith({ title: 'Quick idea', body: '', type: 'regular', reminder_at: null, is_private: false }));
    expect(await screen.findByRole('heading', { name: 'Quick idea' })).toBeInTheDocument();
  });
});
