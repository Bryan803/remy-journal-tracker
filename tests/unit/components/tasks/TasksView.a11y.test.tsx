import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksView } from '@/components/tasks';
import { DONE_PAUSE_MS } from '@/components/tasks/TasksView';
import { ToastProvider } from '@/components/ui';
import { createTask, createTasks, reorderTasks, setTaskCompleted } from '@/actions/tasks';
import type { ListTask } from '@/lib/tasks/list';
import type { Task } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), createTasks: vi.fn(), setTaskCompleted: vi.fn(), importTasks: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), scheduleTask: vi.fn(), rescheduleTask: vi.fn(), unscheduleTask: vi.fn(), reorderTasks: vi.fn() }));
vi.mock('@/actions/task-items', () => ({ addTaskItem: vi.fn(), updateTaskItem: vi.fn(), deleteTaskItem: vi.fn(), reorderTaskItems: vi.fn() }));

const TODAY = '2026-11-17';
const DONE_AT = '2026-11-16T09:00:00Z';
const row = (id: string, name: string, rank: number, overrides: Partial<Task> = {}): Task => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });
const task = (id: string, name: string, rank: number, overrides: Partial<ListTask> = {}): ListTask => ({ ...row(id, name, rank), items: [], dayTask: null, ...overrides });
const THREE = () => [task('a', 'Alpha', 1), task('b', 'Beta', 2), task('c', 'Gamma', 3)];

const view = (tasks: ListTask[]) => render(<ToastProvider><TasksView tasks={tasks} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
const openNames = () => within(screen.getByRole('list', { name: 'Open tasks' })).getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent);
const live = () => screen.getByTestId('tasks-status');
const tick = (name: string) => screen.getByRole('button', { name: `Mark ${name} complete` });
const untick = (name: string) => screen.getByRole('button', { name: `Mark ${name} incomplete` });
const box = () => screen.getByRole('textbox', { name: 'Add a task' });
const rowButton = (name: string) => within(screen.getByRole('list', { name: 'Open tasks' })).getByRole('button', { name: new RegExp(`^${name}`) });
/** Lets a ticked row's pause run out, so it moves to Done. */
const pause = () => act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS); });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

describe('TasksView accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
    // Fake timers drive the pause before a ticked row moves; they still follow real time, so waitFor works.
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  describe('focus when a focused row leaves the list', () => {
    it('ticking a focused row keeps focus on it through the pause, then moves it to the next row’s tick', async () => {
      view(THREE());
      tick('Alpha').focus();
      fireEvent.click(tick('Alpha'));
      await act(async () => {});
      expect(untick('Alpha')).toHaveFocus();
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS - 200); });
      expect(untick('Alpha')).toHaveFocus();
      await act(async () => { vi.advanceTimersByTime(200); });
      expect(tick('Beta')).toHaveFocus();
    });

    it('un-ticking during the pause keeps focus on the row', async () => {
      view(THREE());
      tick('Alpha').focus();
      fireEvent.click(tick('Alpha'));
      fireEvent.click(untick('Alpha'));
      expect(tick('Alpha')).toHaveFocus();
      await pause();
      expect(tick('Alpha')).toHaveFocus();
    });

    it('ticking the focused last row moves focus to the previous row’s tick', async () => {
      view(THREE());
      tick('Gamma').focus();
      fireEvent.click(tick('Gamma'));
      await pause();
      expect(tick('Beta')).toHaveFocus();
    });

    it('ticking the only open row moves focus to the page heading', async () => {
      view([task('a', 'Alpha', 1)]);
      tick('Alpha').focus();
      fireEvent.click(tick('Alpha'));
      await pause();
      expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toHaveFocus();
    });

    it('does not move focus when focus was elsewhere', async () => {
      view(THREE());
      box().focus();
      fireEvent.click(tick('Alpha'));
      await pause();
      expect(box()).toHaveFocus();
    });

    it('un-ticking a focused row in Done moves focus to the next done row', async () => {
      view([task('a', 'Alpha', 1), task('x', 'Xray', 5, { completed_at: '2026-11-16T10:00:00Z' }), task('y', 'Yankee', 6, { completed_at: DONE_AT })]);
      fireEvent.click(screen.getByRole('button', { name: 'Done · 2' }));
      untick('Xray').focus();
      fireEvent.click(untick('Xray'));
      expect(untick('Yankee')).toHaveFocus();
      await act(async () => {});
    });

    it('un-ticking the last done row moves focus to the page heading', async () => {
      view([task('a', 'Alpha', 1), task('x', 'Xray', 5, { completed_at: DONE_AT })]);
      fireEvent.click(screen.getByRole('button', { name: 'Done · 1' }));
      untick('Xray').focus();
      fireEvent.click(untick('Xray'));
      expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toHaveFocus();
      await act(async () => {});
    });
  });

  describe('status messages', () => {
    it('is one polite status region', () => {
      view([]);
      expect(live()).toHaveAttribute('role', 'status');
      expect(live()).toHaveClass('sr-only');
    });

    it('announces a single add once saved, with the task name', async () => {
      const pending = deferred<{ data: Task | null; error: null }>();
      vi.mocked(createTask).mockReturnValue(pending.promise as never);
      view([]);
      fireEvent.change(box(), { target: { value: 'Call the bank' } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      expect(live()).toHaveTextContent('');
      await act(async () => { pending.resolve({ data: row('n', 'Call the bank', 0), error: null }); });
      expect(live()).toHaveTextContent('Added “Call the bank”');
    });

    it('announces a multi-line add as a count', async () => {
      vi.mocked(createTasks).mockResolvedValue({ data: [row('n1', 'One', -2), row('n2', 'Two', -1)], error: null } as never);
      view([]);
      fireEvent.change(box(), { target: { value: 'One\nTwo' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add 2 tasks' }));
      await waitFor(() => expect(live()).toHaveTextContent('Added 2 tasks'));
    });

    it('does not announce a failed add as added', async () => {
      vi.mocked(createTask).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
      view([]);
      fireEvent.change(box(), { target: { value: 'Call the bank' } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      await screen.findByRole('button', { name: 'Retry' });
      expect(live()).not.toHaveTextContent('Added');
    });

    it('announces a tick and an un-tick', async () => {
      view(THREE());
      fireEvent.click(tick('Alpha'));
      expect(live()).toHaveTextContent('Moved to Done: Alpha');
      await pause();
      fireEvent.click(screen.getByRole('button', { name: 'Done · 1' }));
      fireEvent.click(untick('Alpha'));
      expect(live()).toHaveTextContent('Moved back to Tasks: Alpha');
      await act(async () => {});
    });

    it('announces the tag filter result', () => {
      view([task('a', 'Alpha', 1, { tags: ['work'] }), task('b', 'Beta', 2, { tags: ['work'] }), task('c', 'Gamma', 3, { tags: ['home'] })]);
      fireEvent.click(screen.getByRole('button', { name: '#work' }));
      expect(live()).toHaveTextContent('Showing 2 tasks tagged work');
      fireEvent.click(screen.getByRole('button', { name: '#home' }));
      expect(live()).toHaveTextContent('Showing 1 task tagged home');
      fireEvent.click(screen.getByRole('button', { name: 'All' }));
      expect(live()).toHaveTextContent('Showing all tasks');
    });
  });

  it('the tag filter row leaves room above the chips for their focus ring', () => {
    view([task('a', 'Alpha', 1, { tags: ['work'] })]);
    expect(screen.getByRole('group', { name: 'Filter by tag' })).toHaveClass('pt-1');
  });

  describe('Move up / Move down in the task sheet (an alternative to dragging)', () => {
    const sheet = () => screen.getByRole('dialog', { name: /^Task: / });
    const openSheet = (name: string) => fireEvent.click(rowButton(name));
    const moveUp = () => within(sheet()).getByRole('button', { name: 'Move up' });
    const moveDown = () => within(sheet()).getByRole('button', { name: 'Move down' });
    const sheetLive = () => within(sheet()).getByTestId('task-sheet-status');

    it('the sheet’s accessible name includes the task', () => {
      view(THREE());
      openSheet('Beta');
      expect(screen.getByRole('dialog', { name: 'Task: Beta' })).toBeInTheDocument();
    });

    it('moves the task down, saves the full order like a drag, keeps the sheet open and announces the position', async () => {
      vi.mocked(reorderTasks).mockResolvedValue({ data: ['b', 'a', 'c'], error: null } as never);
      view(THREE());
      openSheet('Alpha');
      fireEvent.click(moveDown());
      expect(openNames()).toEqual(['Beta', 'Alpha', 'Gamma']);
      expect(sheet()).toBeInTheDocument();
      expect(sheetLive()).toHaveTextContent('Alpha moved to position 2 of 3');
      await waitFor(() => expect(reorderTasks).toHaveBeenCalledWith(['b', 'a', 'c']));
    });

    it('moves the task up', async () => {
      vi.mocked(reorderTasks).mockResolvedValue({ data: ['a', 'c', 'b'], error: null } as never);
      view(THREE());
      openSheet('Gamma');
      fireEvent.click(moveUp());
      expect(openNames()).toEqual(['Alpha', 'Gamma', 'Beta']);
      expect(sheetLive()).toHaveTextContent('Gamma moved to position 2 of 3');
      await waitFor(() => expect(reorderTasks).toHaveBeenCalledWith(['a', 'c', 'b']));
    });

    it('is unavailable at the ends of the list', () => {
      view(THREE());
      openSheet('Alpha');
      expect(moveUp()).toHaveAttribute('aria-disabled', 'true');
      expect(moveDown()).not.toHaveAttribute('aria-disabled');
      fireEvent.click(moveUp());
      expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(reorderTasks).not.toHaveBeenCalled();
    });

    it('a failed save restores the order and shows a toast', async () => {
      vi.mocked(reorderTasks).mockResolvedValue({ data: null, error: { message: 'out of date' } } as never);
      view(THREE());
      openSheet('Alpha');
      fireEvent.click(moveDown());
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the new order. Try again.');
      expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
    });

    it('is locked while a tick is being saved', async () => {
      const ticking = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValue(ticking.promise as never);
      view(THREE());
      fireEvent.click(tick('Gamma'));
      openSheet('Alpha');
      expect(moveDown()).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(moveDown());
      expect(reorderTasks).not.toHaveBeenCalled();
      await act(async () => { ticking.resolve({ error: null }); });
      // Still locked until the ticked row has left the list.
      expect(moveDown()).toHaveAttribute('aria-disabled', 'true');
      await pause();
      expect(moveDown()).not.toHaveAttribute('aria-disabled', 'true');
    });

    it('is not offered while a tag filter is active', () => {
      view([task('a', 'Alpha', 1, { tags: ['work'] }), task('b', 'Beta', 2, { tags: ['work'] })]);
      fireEvent.click(screen.getByRole('button', { name: '#work' }));
      openSheet('Alpha');
      expect(within(sheet()).queryByRole('button', { name: 'Move up' })).not.toBeInTheDocument();
      expect(within(sheet()).queryByRole('button', { name: 'Move down' })).not.toBeInTheDocument();
    });

    it('is not offered for a done task', () => {
      view([task('a', 'Alpha', 1), task('x', 'Xray', 5, { completed_at: DONE_AT })]);
      fireEvent.click(screen.getByRole('button', { name: 'Done · 1' }));
      fireEvent.click(within(screen.getByRole('list', { name: 'Done tasks' })).getByRole('button', { name: /^Xray/ }));
      expect(within(sheet()).queryByRole('button', { name: 'Move up' })).not.toBeInTheDocument();
    });
  });
});
