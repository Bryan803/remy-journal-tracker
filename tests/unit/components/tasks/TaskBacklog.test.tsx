import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskBacklog } from '@/components/tasks';
import { createTask, importTasks, reorderTasks, updateTask } from '@/actions/tasks';
import type { Task } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), reorderTasks: vi.fn(), importTasks: vi.fn() }));

const task = (id: string, name: string, rank: number): Task => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-09-24T00:00:00Z', updated_at: '2026-09-24T00:00:00Z' });

describe('TaskBacklog', () => {
  it('phone header: History and the overflow menu share a row, Import sits on the next (no lone ⋯)', () => {
    render(<TaskBacklog initialTasks={[]} todayKey="2026-09-24" />);
    const history = screen.getByRole('link', { name: 'History' });
    const actions = history.parentElement!;
    expect(actions.className).toMatch(/(^|\s)grid-cols-2(\s|$)/);
    expect(actions.className).toMatch(/(^|\s)sm:flex(\s|$)/);
    const orderOf = (element: Element) => element.className.toString().match(/(?:^|\s)order-(\d)/)?.[1];
    const menu = screen.getByRole('button', { name: 'Export backlog' }).parentElement!;
    expect([history, menu, screen.getByRole('button', { name: 'Import' })].map(orderOf)).toEqual(['1', '2', '3']);
  });

  beforeEach(() => vi.clearAllMocks());

  it('adds an undated task', async () => {
    const created = task('three', 'Wash car', -1);
    vi.mocked(createTask).mockResolvedValue({ data: created, error: null } as never);
    render(<TaskBacklog initialTasks={[]} todayKey="2026-09-24" />);
    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Wash car' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createTask).toHaveBeenCalledWith({ name: 'Wash car' }));
    expect(await screen.findByText('Wash car')).toBeVisible();
  });

  it('persists keyboard-friendly manual ordering with only the open task ids', async () => {
    const first = task('one', 'First', 0); const second = task('two', 'Second', 1);
    const done = { ...task('three', 'Done', 2), completed_at: '2026-09-23T00:00:00Z' };
    vi.mocked(reorderTasks).mockResolvedValue({ data: ['two', 'one'], error: null } as never);
    render(<TaskBacklog initialTasks={[first, second, done]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Second up' }));
    await waitFor(() => expect(reorderTasks).toHaveBeenCalledWith(['two', 'one']));
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Second');
  });

  const SAMPLE = ['emacs', 'pak karto', 'thesis', 'fix reminders (re;)', 'pending sort to playlists', 'claude api for sorting music?', 'work done yesterday', 'add weeklys for games'].join('\n');
  const openReview = (initialTasks: Task[], text: string) => {
    render(<TaskBacklog initialTasks={initialTasks} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Tasks'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  };
  const cards = () => screen.queryAllByRole('group', { name: /^Import task \d+/ });

  it('paste sample -> Review shows 8 cards', () => {
    openReview([], SAMPLE);
    expect(cards()).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Import 8' })).toBeEnabled();
    expect(within(cards()[3]).getByLabelText('Task name')).toHaveValue('fix reminders (re;)');
  });

  it('editing effort/priority/tags on a card is sent to importTasks', async () => {
    vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 8, skipped: 0, invalid: 0, tasks: [] }, error: null } as never);
    openReview([], SAMPLE);
    const card = cards()[0];
    fireEvent.click(within(card).getByRole('combobox', { name: 'Effort' }));
    fireEvent.click(screen.getByRole('option', { name: '3 / 5' }));
    fireEvent.click(within(card).getByRole('radio', { name: 'High' }));
    const tagInput = within(card).getByLabelText('Add tag');
    fireEvent.change(tagInput, { target: { value: 'Work' } });
    fireEvent.keyDown(tagInput, { key: 'Enter' });
    fireEvent.change(within(card).getByLabelText('Due date'), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import 8' }));
    await waitFor(() => expect(importTasks).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(importTasks).mock.calls[0][0];
    expect(sent).toHaveLength(8);
    expect(sent[0]).toEqual({ name: 'emacs', effort: 3, due_date: '2026-10-01', tags: ['work'], priority: 'high' });
    expect(sent[1]).toEqual({ name: 'pak karto', effort: null, due_date: null, tags: [], priority: 'normal' });
  });

  it('removing a card excludes it and the button reads Import 7', async () => {
    vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 7, skipped: 0, invalid: 0, tasks: [] }, error: null } as never);
    openReview([], SAMPLE);
    fireEvent.click(within(cards()[1]).getByRole('button', { name: 'Remove task 2: pak karto' }));
    expect(cards()).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Import 7' }));
    await waitFor(() => expect(importTasks).toHaveBeenCalled());
    const names = vi.mocked(importTasks).mock.calls[0][0].map((item) => item.name);
    expect(names).toHaveLength(7);
    expect(names).not.toContain('pak karto');
  });

  it('duplicate of existing backlog task shown flagged and excluded', async () => {
    vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 1, skipped: 0, invalid: 0, tasks: [task('n1', 'Call plumber', 1)] }, error: null } as never);
    openReview([task('one', 'Buy milk', 0)], 'buy MILK\nCall plumber');
    expect(cards()).toHaveLength(2);
    expect(within(cards()[0]).getByText('Already in backlog')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Import 1' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));
    await waitFor(() => expect(importTasks).toHaveBeenCalledWith([{ name: 'Call plumber', effort: null, due_date: null, tags: [], priority: 'normal' }]));
    expect(await screen.findByText('Call plumber')).toBeVisible();
  });

  it('renaming a flagged duplicate includes it', () => {
    openReview([task('one', 'Buy milk', 0)], 'Buy milk\nCall plumber');
    expect(screen.getByRole('button', { name: 'Import 1' })).toBeInTheDocument();
    fireEvent.change(within(cards()[0]).getByLabelText('Task name'), { target: { value: 'Buy oat milk' } });
    expect(screen.getByRole('button', { name: 'Import 2' })).toBeInTheDocument();
  });

  it('reports parse errors above the cards and Back returns to the paste step', () => {
    openReview([], `ok task\n${'x'.repeat(201)}`);
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(/exceeds 200/);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Tasks')).toHaveValue(`ok task\n${'x'.repeat(201)}`);
  });

  it('tag filter shows only matching tasks', () => {
    const a = { ...task('a', 'Alpha', 0), tags: ['work'] }; const b = { ...task('b', 'Beta', 1), tags: ['home'] }; const c = task('c', 'Gamma', 2);
    render(<TaskBacklog initialTasks={[a, b, c]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: '#work' }));
    expect(screen.getByText('Alpha')).toBeVisible();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(screen.queryByText('Gamma')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Gamma')).toBeVisible();
  });

  it('shows priority badge only for low/high, tags and due date', () => {
    const hi = { ...task('a', 'Alpha', 0), priority: 'high' as const, tags: ['work'], due_date: '2026-09-30' };
    render(<TaskBacklog initialTasks={[hi, task('b', 'Beta', 1)]} todayKey="2026-09-24" />);
    expect(screen.getAllByText('High priority')).toHaveLength(1);
    expect(screen.queryByText(/Normal priority/)).not.toBeInTheDocument();
    expect(screen.getByText(/Due/)).toBeVisible();
    expect(screen.queryByText(/^Late \d/)).not.toBeInTheDocument();
  });

  it('edit form sends all fields to updateTask', async () => {
    const full = { ...task('a', 'Alpha', 0), effort: 2, priority: 'high' as const, tags: ['work'], due_date: '2026-09-30' };
    vi.mocked(updateTask).mockResolvedValue({ data: { ...full, name: 'Alpha 2' }, error: null } as never);
    render(<TaskBacklog initialTasks={[full]} todayKey="2026-09-24" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(within(screen.getByRole('article')).getByLabelText('Task name'), { target: { value: 'Alpha 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('a', { name: 'Alpha 2', due_date: '2026-09-30', tags: ['work'], priority: 'high' }));
  });

  it('past-due open task shows Late badge', () => {
    const late = { ...task('a', 'Alpha', 0), due_date: '2026-09-21' };
    render(<TaskBacklog initialTasks={[late]} todayKey="2026-09-24" />);
    expect(screen.getByText('Late 3d')).toBeVisible();
    expect(screen.getByText('Late 3 days')).toHaveClass('sr-only');
  });

  it('Late badge subtracts break days, and shows none while today is a break day', () => {
    const late = { ...task('a', 'Alpha', 0), due_date: '2026-09-21' };
    const { unmount } = render(<TaskBacklog initialTasks={[late]} todayKey="2026-09-24" breakDays={['2026-09-22']} />);
    expect(screen.getByText('Late 2d')).toBeVisible();
    unmount();
    render(<TaskBacklog initialTasks={[late]} todayKey="2026-09-24" breakDays={['2026-09-24']} />);
    expect(screen.queryByText(/^Late \d/)).not.toBeInTheDocument();
  });
});
