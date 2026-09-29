import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskBacklog } from '@/components/tasks';
import { createTask, importTasks, promoteTask, reorderTasks, suggestTasks } from '@/actions/tasks';
import type { Task } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), promoteTask: vi.fn(), reorderTasks: vi.fn(), suggestTasks: vi.fn(), importTasks: vi.fn() }));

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

  it('promotes a backlog task onto a past date via the Yesterday chip and links to view it', async () => {
    const first = task('one', 'Old chore', 0);
    vi.mocked(promoteTask).mockResolvedValue({ data: { id: 'day-task' }, error: null } as never);
    render(<TaskBacklog initialTasks={[first]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Schedule Old chore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to day' }));
    await waitFor(() => expect(promoteTask).toHaveBeenCalledWith('one', { taskDate: '2026-09-23', type: 'yes_no' }));
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/Added to/);
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/?date=2026-09-23');
  });

  it('requests the server suggestion order', async () => {
    const first = task('one', 'First', 0); const second = task('two', 'Second', 1);
    vi.mocked(suggestTasks).mockResolvedValue({ data: [second, first], error: null } as never);
    render(<TaskBacklog initialTasks={[first, second]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest order' }));
    await waitFor(() => expect(suggestTasks).toHaveBeenCalled());
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Second');
  });

  it('previews new/duplicate/invalid counts and imports only the new tasks', async () => {
    const existing = task('one', 'Buy milk', 0);
    vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 2, skipped: 1, invalid: 1, tasks: [task('n1', 'Call plumber', 1), task('n2', 'Water plants', 2)] }, error: null } as never);
    render(<TaskBacklog initialTasks={[existing]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const longName = 'x'.repeat(201);
    fireEvent.change(screen.getByLabelText('Tasks'), { target: { value: `Buy milk\nCall plumber | 1\nWater plants | 2\n${longName}` } });
    // Preview: "Buy milk" already exists (duplicate), two are new, one is too long (invalid).
    expect(screen.getByRole('status')).toHaveTextContent('2 new · 1 duplicate skipped · 1 invalid');
    fireEvent.click(screen.getByRole('button', { name: /Import 2 tasks/ }));
    // Only the two new items (deduped against the existing "Buy milk") are sent to the server.
    await waitFor(() => expect(importTasks).toHaveBeenCalledWith([{ name: 'Call plumber', effort: 1 }, { name: 'Water plants', effort: 2 }]));
    expect(await screen.findByText('Water plants')).toBeVisible();
  });
});
