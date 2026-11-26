import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksView } from '@/components/tasks';
import { DONE_PAUSE_MS } from '@/components/tasks/TasksView';
import { ToastProvider } from '@/components/ui';
import { createTask, reorderTasks, setTaskCompleted } from '@/actions/tasks';
import type { ListTask } from '@/lib/tasks/list';
import { mockRowLayout, press } from './dnd-test-utils';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), createTasks: vi.fn(), setTaskCompleted: vi.fn(), importTasks: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), scheduleTask: vi.fn(), rescheduleTask: vi.fn(), unscheduleTask: vi.fn(), reorderTasks: vi.fn() }));
vi.mock('@/actions/task-items', () => ({ addTaskItem: vi.fn(), updateTaskItem: vi.fn(), deleteTaskItem: vi.fn(), reorderTaskItems: vi.fn() }));

const TODAY = '2026-11-17';
const task = (id: string, name: string, rank: number, overrides: Partial<ListTask> = {}): ListTask => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', items: [], dayTask: null, ...overrides });
const THREE = () => [task('a', 'Alpha', 1), task('b', 'Beta', 2), task('c', 'Gamma', 3)];

const ui = (tasks: ListTask[]) => <ToastProvider><TasksView tasks={tasks} todayKey={TODAY} timeZone="UTC" /></ToastProvider>;
const openNames = () => within(screen.getByRole('list', { name: 'Open tasks' })).getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent);
const handle = (name: string) => screen.getByRole('button', { name: `Reorder ${name}` });
const handles = () => screen.queryAllByRole('button', { name: /^Reorder / });
/** Lets a ticked row's pause run out, so it moves to Done. */
const pause = () => act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS); });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
const ok = (ids: string[]) => ({ data: ids, error: null }) as never;
const failed = { data: null, error: { message: 'Task order is out of date' } } as never;

/** Focus a handle, lift with Space, move one place down, drop with Space. */
async function moveDown(name: string) {
  handle(name).focus();
  await press(handle(name), 'Space');
  await press(document.body, 'ArrowDown');
  await press(document.body, 'Space');
}

describe('TasksView reordering', () => {
  // Fake timers drive the pause before a ticked row moves; they still follow real time, so waitFor works.
  beforeEach(() => { vi.clearAllMocks(); mockRowLayout(); vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('each open row has a handle button labelled "Reorder <task name>"', () => {
    render(ui(THREE()));
    expect(handles().map((button) => button.getAttribute('aria-label'))).toEqual(['Reorder Alpha', 'Reorder Beta', 'Reorder Gamma']);
  });

  it('keyboard reorder shows the new order at once and saves the full open id order', async () => {
    const saving = deferred<never>();
    vi.mocked(reorderTasks).mockReturnValue(saving.promise);
    render(ui(THREE()));
    await moveDown('Alpha');
    expect(openNames()).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(reorderTasks).toHaveBeenCalledTimes(1);
    expect(reorderTasks).toHaveBeenCalledWith(['b', 'a', 'c']);
    await act(async () => { saving.resolve(ok(['b', 'a', 'c'])); });
    expect(openNames()).toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it('a failed save restores the previous order and shows a toast', async () => {
    vi.mocked(reorderTasks).mockResolvedValue(failed);
    render(ui(THREE()));
    await moveDown('Alpha');
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the new order. Try again.');
    expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('a save that throws also restores the previous order', async () => {
    vi.mocked(reorderTasks).mockRejectedValue(new Error('network'));
    render(ui(THREE()));
    await moveDown('Alpha');
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the new order. Try again.');
    expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('a server refresh while the save is in flight does not scramble the new order', async () => {
    const saving = deferred<never>();
    vi.mocked(reorderTasks).mockReturnValue(saving.promise);
    const { rerender } = render(ui(THREE()));
    await moveDown('Alpha');
    rerender(ui(THREE()));
    expect(openNames()).toEqual(['Beta', 'Alpha', 'Gamma']);
    await act(async () => { saving.resolve(ok(['b', 'a', 'c'])); });
    expect(openNames()).toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it('a second move made before the first is saved is sent after it, and the last order wins', async () => {
    const first = deferred<never>();
    vi.mocked(reorderTasks).mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(['b', 'c', 'a']));
    render(ui(THREE()));
    await moveDown('Alpha');
    await moveDown('Alpha');
    expect(openNames()).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect(reorderTasks).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(ok(['b', 'a', 'c'])); });
    await waitFor(() => expect(reorderTasks).toHaveBeenCalledTimes(2));
    expect(reorderTasks).toHaveBeenLastCalledWith(['b', 'c', 'a']);
    await act(async () => {});
    expect(openNames()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  describe('a queued move is sent with the open set as it is when its turn comes', () => {
    const addTask = (value: string) => {
      const box = screen.getByRole('textbox', { name: 'Add a task' });
      fireEvent.change(box, { target: { value } });
      fireEvent.keyDown(box, { key: 'Enter' });
    };

    it('a task added while the first save is on its way is included, where it shows', async () => {
      const first = deferred<never>();
      vi.mocked(reorderTasks).mockReturnValueOnce(first.promise).mockResolvedValue(ok([]));
      vi.mocked(createTask).mockResolvedValue({ data: { ...task('n', 'New', -1), items: undefined, dayTask: undefined }, error: null } as never);
      render(ui(THREE()));
      await moveDown('Alpha');
      await moveDown('Alpha');
      addTask('New');
      await act(async () => {});
      expect(openNames()).toEqual(['New', 'Beta', 'Gamma', 'Alpha']);
      await act(async () => { first.resolve(ok(['b', 'a', 'c'])); });
      await waitFor(() => expect(reorderTasks).toHaveBeenCalledTimes(2));
      expect(reorderTasks).toHaveBeenLastCalledWith(['n', 'b', 'c', 'a']);
      await act(async () => {});
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(openNames()).toEqual(['New', 'Beta', 'Gamma', 'Alpha']);
    });

    it('a task ticked while the first save is on its way is left out', async () => {
      const first = deferred<never>();
      vi.mocked(reorderTasks).mockReturnValueOnce(first.promise).mockResolvedValue(ok([]));
      vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'c', completed: true }, error: null } as never);
      render(ui(THREE()));
      await moveDown('Alpha');
      await moveDown('Alpha');
      fireEvent.click(screen.getByRole('button', { name: 'Mark Gamma complete' }));
      await act(async () => {});
      await act(async () => { first.resolve(ok(['b', 'a', 'c'])); });
      await act(async () => {});
      // The tick is answered, but the row is still pausing in the list: the queued move waits for it.
      expect(reorderTasks).toHaveBeenCalledTimes(1);
      await pause();
      await waitFor(() => expect(reorderTasks).toHaveBeenCalledTimes(2));
      expect(reorderTasks).toHaveBeenLastCalledWith(['b', 'a']);
      await act(async () => {});
      expect(openNames()).toEqual(['Beta', 'Alpha']);
    });

    it('waits for a tick still on its way, then sends without it', async () => {
      const first = deferred<never>();
      const ticking = deferred<never>();
      vi.mocked(reorderTasks).mockReturnValueOnce(first.promise).mockResolvedValue(ok([]));
      vi.mocked(setTaskCompleted).mockReturnValue(ticking.promise);
      render(ui(THREE()));
      await moveDown('Alpha');
      await moveDown('Alpha');
      fireEvent.click(screen.getByRole('button', { name: 'Mark Gamma complete' }));
      await act(async () => { first.resolve(ok(['b', 'a', 'c'])); });
      await act(async () => {});
      expect(reorderTasks).toHaveBeenCalledTimes(1);
      await act(async () => { ticking.resolve({ data: { id: 'c', completed: true }, error: null } as never); });
      await pause();
      await waitFor(() => expect(reorderTasks).toHaveBeenCalledTimes(2));
      expect(reorderTasks).toHaveBeenLastCalledWith(['b', 'a']);
    });
  });

  it('the Done section has no handles', () => {
    render(ui([task('a', 'Alpha', 1), task('d', 'Old chore', 5, { completed_at: '2026-11-16T09:00:00Z' })]));
    fireEvent.click(screen.getByRole('button', { name: 'Done · 1' }));
    expect(within(screen.getByRole('list', { name: 'Done tasks' })).queryByRole('button', { name: /^Reorder / })).not.toBeInTheDocument();
    expect(handles().map((button) => button.getAttribute('aria-label'))).toEqual(['Reorder Alpha']);
  });

  it('with a tag filter active the handles are hidden and a hint reads "Clear the filter to reorder"', () => {
    render(ui([task('a', 'Alpha', 1, { tags: ['work'] }), task('b', 'Beta', 2)]));
    fireEvent.click(screen.getByRole('button', { name: '#work' }));
    expect(handles()).toHaveLength(0);
    expect(screen.getByText('Clear the filter to reorder')).toBeVisible();
  });

  it('shows no hint when no filter is active', () => {
    render(ui(THREE()));
    expect(screen.queryByText('Clear the filter to reorder')).not.toBeInTheDocument();
  });

  it('while a row is being added it has no handle, the others cannot start a move, and its temporary id is never sent', async () => {
    vi.mocked(createTask).mockReturnValue(new Promise(() => {}) as never);
    render(ui(THREE()));
    const box = screen.getByRole('textbox', { name: 'Add a task' });
    fireEvent.change(box, { target: { value: 'Call the bank' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(openNames()).toEqual(['Call the bank', 'Alpha', 'Beta', 'Gamma']);
    expect(screen.queryByRole('button', { name: 'Reorder Call the bank' })).not.toBeInTheDocument();
    expect(handle('Alpha')).toHaveAttribute('aria-disabled', 'true');
    await moveDown('Alpha');
    expect(reorderTasks).not.toHaveBeenCalled();
    expect(openNames()).toEqual(['Call the bank', 'Alpha', 'Beta', 'Gamma']);
  });

  it('while a tick is still being saved the handles cannot start a move', async () => {
    vi.mocked(setTaskCompleted).mockReturnValue(new Promise(() => {}) as never);
    render(ui(THREE()));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Gamma complete' }));
    expect(handle('Alpha')).toHaveAttribute('aria-disabled', 'true');
    await moveDown('Alpha');
    expect(reorderTasks).not.toHaveBeenCalled();
  });

  it('while a ticked row is pausing before it moves to Done the handles cannot start a move', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'c', completed: true }, error: null } as never);
    vi.mocked(reorderTasks).mockResolvedValue(ok([]));
    render(ui(THREE()));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Gamma complete' }));
    await act(async () => {});
    expect(setTaskCompleted).toHaveBeenCalledWith('c', true);
    expect(handle('Alpha')).toHaveAttribute('aria-disabled', 'true');
    await moveDown('Alpha');
    expect(reorderTasks).not.toHaveBeenCalled();
    await pause();
    expect(handle('Alpha')).not.toHaveAttribute('aria-disabled', 'true');
    await moveDown('Alpha');
    expect(reorderTasks).toHaveBeenCalledWith(['b', 'a']);
  });
});
