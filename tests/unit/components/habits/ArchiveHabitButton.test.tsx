import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchiveHabitButton } from '@/components/habits/ArchiveHabitButton';
import { setHabitsArchived } from '@/actions/habits';

vi.mock('@/actions/habits', () => ({
  setHabitsArchived: vi.fn(),
}));

describe('ArchiveHabitButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(setHabitsArchived).mockResolvedValue({ count: 1, error: null });
  });

  it('requires confirmation before archiving a habit', async () => {
    render(<ArchiveHabitButton habitId="habit-1" habitName="Read" archived={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Archive Read?');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(setHabitsArchived).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive habit' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(setHabitsArchived).toHaveBeenCalledExactlyOnceWith(['habit-1'], true);
  });

  it('restores an archived habit at once, and says when that failed', async () => {
    vi.mocked(setHabitsArchived).mockResolvedValue({ count: 0, error: { name: 'Error', message: 'Connection lost' } });
    render(<ArchiveHabitButton habitId="habit-1" habitName="Read" archived />);

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
    expect(setHabitsArchived).toHaveBeenCalledExactlyOnceWith(['habit-1'], false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
