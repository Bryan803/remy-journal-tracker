import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskBacklog } from '@/components/tasks';
import { createTask, promoteTask, reorderTasks, suggestTasks } from '@/actions/tasks';
import type { Task } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), promoteTask: vi.fn(), reorderTasks: vi.fn(), suggestTasks: vi.fn() }));

const task = (id: string, name: string, rank: number): Task => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, created_at: '2026-09-24T00:00:00Z', updated_at: '2026-09-24T00:00:00Z' });

describe('TaskBacklog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('adds an undated task with an optional effort tag', async () => {
    const created = { ...task('three', 'Wash car', 0), effort: 2 };
    vi.mocked(createTask).mockResolvedValue({ data: created, error: null } as never);
    render(<TaskBacklog initialTasks={[]} todayKey="2026-09-24" />);
    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Wash car' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Effort (optional)' }));
    fireEvent.click(screen.getByRole('option', { name: '2 / 5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createTask).toHaveBeenCalledWith({ name: 'Wash car', effort: 2 }));
    expect(await screen.findByText('Wash car')).toBeVisible();
  });

  it('persists keyboard-friendly manual ordering and promotes through the day-task contract', async () => {
    const first = task('one', 'First', 0); const second = task('two', 'Second', 1);
    vi.mocked(reorderTasks).mockResolvedValue({ data: [{ ...second, rank: 0, is_manually_ranked: true }, { ...first, rank: 1 }], error: null } as never);
    vi.mocked(promoteTask).mockResolvedValue({ data: { id: 'day-task' }, error: null } as never);
    render(<TaskBacklog initialTasks={[first, second]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Second up' }));
    await waitFor(() => expect(reorderTasks).toHaveBeenCalledWith(['two', 'one'], 'two'));
    fireEvent.click(screen.getByRole('button', { name: 'Schedule Second' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to day' }));
    await waitFor(() => expect(promoteTask).toHaveBeenCalledWith('two', { taskDate: '2026-09-24', type: 'yes_no' }));
    expect(screen.queryByText('Second')).not.toBeInTheDocument();
  });

  it('requests the server suggestion order', async () => {
    const first = task('one', 'First', 0); const second = task('two', 'Second', 1);
    vi.mocked(suggestTasks).mockResolvedValue({ data: [second, first], error: null } as never);
    render(<TaskBacklog initialTasks={[first, second]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest order' }));
    await waitFor(() => expect(suggestTasks).toHaveBeenCalled());
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Second');
  });
});
