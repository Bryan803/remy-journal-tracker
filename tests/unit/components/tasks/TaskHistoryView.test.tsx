import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskHistoryView } from '@/components/tasks/TaskHistoryView';
import type { HistoryItem } from '@/actions/task-history';
const restore = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('@/actions/task-history', () => ({ restoreTaskHistory: restore }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
it('filters and restores deleted items; completed items link to their day', async () => {
  const base = { user_id: 'owner', source: 'day_task', snapshot: { task: { type: 'yes_no' } }, original_date: '2026-09-29', moved_to_date: null, created_at: '2026-09-30T00:00:00Z' };
  render(<TaskHistoryView timeZone="Asia/Jakarta" initialItems={[{ ...base, id: 'a', name: 'Deleted task', action: 'deleted' }, { ...base, id: 'b', name: 'Done task', action: 'completed' }] as HistoryItem[]} />);
  expect(screen.getByRole('link', { name: /View day/ })).toHaveAttribute('href', '/?date=2026-09-29');
  fireEvent.click(screen.getByRole('button', { name: 'Deleted' }));
  expect(screen.queryByText('Done task')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Restore Deleted task' }));
  await waitFor(() => expect(restore).toHaveBeenCalledWith('a'));
  expect(await screen.findByText('Task restored.')).toBeInTheDocument();
});
it('offers no day link for a task completed in the list', () => {
  const item = { id: 'c', user_id: 'owner', source: 'backlog', action: 'completed', name: 'List task', snapshot: {}, original_date: null, moved_to_date: null, created_at: '2026-09-30T00:00:00Z' };
  render(<TaskHistoryView timeZone="Asia/Jakarta" initialItems={[item] as HistoryItem[]} />);
  expect(screen.getByText('List task')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /View day/ })).not.toBeInTheDocument();
});
