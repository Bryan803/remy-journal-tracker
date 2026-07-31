import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteHabitButton } from '@/components/habits/DeleteHabitButton';
import { deleteHabit } from '@/actions/habits';

const replace = vi.fn();
const refresh = vi.fn();

vi.mock('@/actions/habits', () => ({
  deleteHabit: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh }),
}));

describe('DeleteHabitButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requires confirmation before deleting a habit', async () => {
    vi.mocked(deleteHabit).mockResolvedValue({ error: null } as never);
    render(<DeleteHabitButton habitId="habit-1" habitName="Read" />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Delete Read?');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deleteHabit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete habit' }));

    await waitFor(() => expect(deleteHabit).toHaveBeenCalledWith('habit-1'));
    expect(replace).toHaveBeenCalledWith('/habits');
    expect(refresh).not.toHaveBeenCalled();
  });
});
