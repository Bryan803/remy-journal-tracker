import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskHistoryView } from '@/components/tasks/TaskHistoryView';
import type { HistoryItem } from '@/actions/task-history';
const restore = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('@/actions/task-history', () => ({ restoreTaskHistory: restore }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.useRealTimers());

it.each(['completed', 'deleted', 'moved'] as const)('shows readable, accessible %s history', (action) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  const item = {
    id: 'readable', user_id: 'owner', source: 'day_task', action,
    name: 'A long task name that stays fully readable',
    snapshot: { task: { type: 'yes_no' } }, original_date: '2026-12-26',
    moved_to_date: action === 'moved' ? '2026-12-27' : null,
    created_at: '2026-12-27T23:30:00Z',
  } as HistoryItem;
  render(<TaskHistoryView timeZone="Asia/Jakarta" initialItems={[item]} />);
  const row = screen.getByRole('listitem');
  const label = action === 'moved' ? 'Moved to 27 Dec' : action === 'completed' ? 'Completed' : 'Deleted';
  expect(within(row).getByText(label)).toBeVisible();
  expect(row).toHaveAccessibleName(`${label}: ${item.name}`);
  expect(row).toHaveTextContent('Day task · Assigned 26 Dec · 06:30');
  expect(row.textContent).not.toMatch(/yes_no|day_task|backlog|\d{4}-\d{2}-\d{2}|T23:30/);
  expect(within(row).getByRole('heading')).not.toHaveClass('line-through');
  if (action === 'completed') expect(row.querySelector('.status-mark--done')).toBeInTheDocument();
});

it('includes another year and keeps calendar dates stable west of UTC', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T01:00:00Z'));
  render(<TaskHistoryView timeZone="America/Los_Angeles" initialItems={[{
    id: 'moved', user_id: 'owner', source: 'backlog', action: 'moved', name: 'Moved list task',
    snapshot: {}, original_date: null, moved_to_date: '2025-12-27', created_at: '2027-01-01T01:00:00Z',
  } as HistoryItem]} />);
  expect(screen.getByRole('listitem')).toHaveAccessibleName('Moved to 27 Dec 2025: Moved list task');
  expect(screen.getByRole('listitem')).toHaveTextContent('Task list · 17:00');
});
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
