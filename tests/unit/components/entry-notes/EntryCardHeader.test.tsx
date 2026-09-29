import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EntryCardHeader, NoteToggle } from '@/components/entry-notes/EntryCardHeader';
import { EntryNoteEditor } from '@/components/entry-notes/EntryNoteEditor';

function Card({ onSave }: { onSave: (note: string) => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  return (
    <EntryCardHeader
      title="A very long habit title that will wrap across multiple lines on narrow screens"
      note={<NoteToggle hasNote={false} open={open} onToggle={() => setOpen((v) => !v)} />}
      trailing={<button type="button">controls</button>}
      noteEditor={<EntryNoteEditor label="Habit" open={open} onSave={onSave} />}
    />
  );
}

describe('EntryCardHeader', () => {
  it('keeps the Note toggle top-aligned with the title (items-start container)', () => {
    render(<Card onSave={vi.fn().mockResolvedValue(null)} />);
    const toggle = screen.getByRole('button', { name: /Note/ });
    // The title+note cell uses items-start so the note stays aligned with the title's first line.
    const cell = toggle.parentElement as HTMLElement;
    expect(cell.className).toContain('items-start');
    expect(cell).toHaveTextContent('A very long habit title');
  });

  it('opens the note editor under the title and saves', async () => {
    const onSave = vi.fn().mockResolvedValue('hello');
    render(<Card onSave={onSave} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Note/ }));
    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'hello' } });
    fireEvent.submit(textarea.closest('form')!);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('hello'));
  });
});
