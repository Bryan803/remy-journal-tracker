import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksView } from '@/components/tasks';
import { DONE_PAUSE_MS } from '@/components/tasks/TasksView';
import { ToastProvider } from '@/components/ui';
import { createTask, createTasks, deleteTask, importTasks, setTaskCompleted, updateTask } from '@/actions/tasks';
import type { ListTask } from '@/lib/tasks/list';
import type { DayTask, Task } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ createTask: vi.fn(), createTasks: vi.fn(), setTaskCompleted: vi.fn(), importTasks: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn(), scheduleTask: vi.fn(), rescheduleTask: vi.fn(), unscheduleTask: vi.fn(), reorderTasks: vi.fn() }));
vi.mock('@/actions/task-items', () => ({ addTaskItem: vi.fn(), updateTaskItem: vi.fn(), deleteTaskItem: vi.fn(), reorderTaskItems: vi.fn() }));

const TODAY = '2026-11-17';

const row = (id: string, name: string, rank: number, overrides: Partial<Task> = {}): Task => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });
const task = (id: string, name: string, rank: number, overrides: Partial<ListTask> = {}): ListTask => ({ ...row(id, name, rank), items: [], dayTask: null, ...overrides });
const dayTask = (sourceId: string, overrides: Partial<DayTask> = {}): DayTask => ({ id: `day-${sourceId}`, user_id: 'user', name: 'x', task_date: TODAY, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: sourceId, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });

const view = (tasks: ListTask[]) => render(<ToastProvider><TasksView tasks={tasks} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
const openList = () => screen.getByRole('list', { name: 'Open tasks' });
const openNames = () => within(openList()).getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent);
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More task actions' }));
const box = () => screen.getByRole('textbox', { name: 'Add a task' });
const add = (value: string) => { fireEvent.change(box(), { target: { value } }); fireEvent.keyDown(box(), { key: 'Enter' }); };
/** Lets a ticked row's pause run out, so it moves to Done. */
const pause = () => act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS); });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

describe('TasksView', () => {
  // Fake timers drive the pause before a ticked row moves; they still follow real time, so waitFor works.
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => vi.useRealTimers());

  it('shows the page title and the empty state when there are no tasks', () => {
    view([]);
    expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    expect(screen.getByText('Nothing here yet. Type a task above and press Enter.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
  });

  it('lists open tasks by rank', () => {
    view([task('b', 'Beta', 2), task('a', 'Alpha', 1)]);
    expect(openNames()).toEqual(['Alpha', 'Beta']);
  });

  it('optimistic add puts the new row first straight away, and keeps it once saved', async () => {
    const pending = deferred<{ data: Task | null; error: null }>();
    vi.mocked(createTask).mockReturnValue(pending.promise as never);
    view([task('a', 'Alpha', 1)]);
    add('Call the bank');
    expect(openNames()).toEqual(['Call the bank', 'Alpha']);
    expect(createTask).toHaveBeenCalledWith({ name: 'Call the bank' });
    await act(async () => { pending.resolve({ data: row('new', 'Call the bank', 0), error: null }); });
    expect(openNames()).toEqual(['Call the bank', 'Alpha']);
    expect(screen.getByRole('button', { name: 'Mark Call the bank complete' })).toBeEnabled();
  });

  it('a multi-line add creates every task in one call, first line on top', async () => {
    vi.mocked(createTasks).mockResolvedValue({ data: [row('n1', 'One', -2), row('n2', 'Two', -1)], error: null } as never);
    view([task('a', 'Alpha', 1)]);
    fireEvent.change(box(), { target: { value: 'One\nTwo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 tasks' }));
    expect(openNames()).toEqual(['One', 'Two', 'Alpha']);
    await waitFor(() => expect(createTasks).toHaveBeenCalledWith(['One', 'Two']));
    await act(async () => {});
    expect(openNames()).toEqual(['One', 'Two', 'Alpha']);
  });

  it('a failed add removes the optimistic row and gives the text back with Retry', async () => {
    vi.mocked(createTask).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    view([task('a', 'Alpha', 1)]);
    add('Call the bank');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();
    expect(openNames()).toEqual(['Alpha']);
    expect(box()).toHaveValue('Call the bank');
  });

  it('ticking a task shows it done in place, then moves it to Done after the pause, and calls setTaskCompleted(id, true)', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'a', completed: true }, error: null } as never);
    view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
    expect(openNames()).toEqual(['Alpha', 'Beta']);
    expect(within(openList()).getByRole('button', { name: 'Mark Alpha incomplete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
    await waitFor(() => expect(setTaskCompleted).toHaveBeenCalledWith('a', true));
    await act(async () => {});
    // The server answered before the pause ran out: the row still waits.
    expect(openNames()).toEqual(['Alpha', 'Beta']);
    await pause();
    expect(openNames()).toEqual(['Beta']);
    expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
  });

  it('a failed tick rolls the row back and shows a toast', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
    expect(openNames()).toEqual(['Alpha', 'Beta']);
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update “Alpha”. Try again.');
    expect(openNames()).toEqual(['Alpha', 'Beta']);
    expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeInTheDocument();
    await pause();
    expect(openNames()).toEqual(['Alpha', 'Beta']);
    expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
  });

  describe('quick taps on one row', () => {
    type Answer = { data: { id: string; completed: boolean } | null; error: { message: string } | null };
    const okAnswer = (completed: boolean): Answer => ({ data: { id: 'a', completed }, error: null });
    // Quick taps land while the ticked row is still pausing in the open list.
    const untick = () => fireEvent.click(within(openList()).getByRole('button', { name: 'Mark Alpha incomplete' }));

    it('tick then un-tick: the un-tick is only sent once the tick is answered, and the row ends open', async () => {
      const calls: { args: [string, boolean]; answer: ReturnType<typeof deferred<Answer>> }[] = [];
      vi.mocked(setTaskCompleted).mockImplementation(((id: string, value: boolean) => { const answer = deferred<Answer>(); calls.push({ args: [id, value], answer }); return answer.promise; }) as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      untick();
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      // The second tap waits: the server can never receive them out of order.
      expect(calls.map((call) => call.args)).toEqual([['a', true]]);
      await act(async () => { calls[0].answer.resolve(okAnswer(true)); });
      expect(calls.map((call) => call.args)).toEqual([['a', true], ['a', false]]);
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      await act(async () => { calls[1].answer.resolve(okAnswer(false)); });
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('tick, un-tick, tick again: only the first is sent, since the server already has the final state', async () => {
      const first = deferred<Answer>();
      vi.mocked(setTaskCompleted).mockReturnValueOnce(first.promise as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      untick();
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      await act(async () => { first.resolve(okAnswer(true)); });
      await act(async () => {});
      expect(setTaskCompleted).toHaveBeenCalledTimes(1);
      await pause();
      expect(openNames()).toEqual(['Beta']);
      expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
    });

    it('if the first tap fails, the queued tap is dropped and the row shows what the server has', async () => {
      const first = deferred<Answer>();
      vi.mocked(setTaskCompleted).mockReturnValueOnce(first.promise as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      untick();
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { first.resolve({ data: null, error: { message: 'offline' } }); });
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update “Alpha”. Try again.');
      expect(setTaskCompleted).toHaveBeenCalledTimes(1);
      expect(openNames()).toEqual(['Alpha', 'Beta']);
    });
  });

  it('a server refresh arriving while an add and a tick are in flight keeps both and never shows a row twice', async () => {
    const adding = deferred<{ data: Task | null; error: null }>();
    const ticking = deferred<{ data: { id: string; completed: boolean }; error: null }>();
    vi.mocked(createTask).mockReturnValue(adding.promise as never);
    vi.mocked(setTaskCompleted).mockReturnValue(ticking.promise as never);
    const { rerender } = view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    add('Call the bank');
    fireEvent.click(screen.getByRole('button', { name: 'Mark Beta complete' }));
    expect(openNames()).toEqual(['Call the bank', 'Alpha', 'Beta']);
    // The refresh already has the new row (the insert landed first) but not the tick.
    rerender(<ToastProvider><TasksView tasks={[task('new', 'Call the bank', 0), task('a', 'Alpha', 1), task('b', 'Beta', 2)]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
    expect(openNames()).toEqual(['Call the bank', 'Alpha', 'Beta']);
    await pause();
    expect(openNames()).toEqual(['Call the bank', 'Alpha']);
    await act(async () => { ticking.resolve({ data: { id: 'b', completed: true }, error: null }); });
    expect(openNames()).toEqual(['Call the bank', 'Alpha']);
    await act(async () => { adding.resolve({ data: row('new', 'Call the bank', 0), error: null }); });
    expect(openNames()).toEqual(['Call the bank', 'Alpha']);
    expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Mark Call the bank complete' })).toBeEnabled();
  });

  it('two adds of the same name: a refresh carrying one of them shows each row once', async () => {
    const first = deferred<{ data: Task | null; error: null }>();
    const second = deferred<{ data: Task | null; error: null }>();
    vi.mocked(createTask).mockReturnValueOnce(first.promise as never).mockReturnValueOnce(second.promise as never);
    const { rerender } = view([task('a', 'Alpha', 1)]);
    add('Milk');
    add('Milk');
    expect(openNames()).toEqual(['Milk', 'Milk', 'Alpha']);
    rerender(<ToastProvider><TasksView tasks={[task('m1', 'Milk', 0), task('a', 'Alpha', 1)]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
    expect(openNames()).toEqual(['Milk', 'Milk', 'Alpha']);
    await act(async () => { first.resolve({ data: row('m1', 'Milk', 0), error: null }); });
    expect(openNames()).toEqual(['Milk', 'Milk', 'Alpha']);
    await act(async () => { second.resolve({ data: row('m2', 'Milk', -1), error: null }); });
    expect(openNames()).toEqual(['Milk', 'Milk', 'Alpha']);
  });

  it('ticking a linked yes/no task scheduled for a later day also moves it to Done', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'a', completed: true }, error: null } as never);
    view([task('a', 'Alpha', 1, { dayTask: dayTask('a', { task_date: '2026-11-20' }) })]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
    await waitFor(() => expect(setTaskCompleted).toHaveBeenCalledWith('a', true));
    await pause();
    expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Open tasks' })).not.toBeInTheDocument();
  });

  describe('the pause before a ticked row moves to Done', () => {
    const ticked = (name: string) => within(openList()).getByRole('button', { name: `Mark ${name} incomplete` });
    beforeEach(() => vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'x', completed: true }, error: null } as never));

    it('quick ticks on two rows each wait their own pause', async () => {
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2), task('c', 'Gamma', 3)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS / 2); });
      fireEvent.click(screen.getByRole('button', { name: 'Mark Beta complete' }));
      expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(ticked('Alpha')).toBeInTheDocument();
      expect(ticked('Beta')).toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS / 2); });
      expect(openNames()).toEqual(['Beta', 'Gamma']);
      expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS / 2); });
      expect(openNames()).toEqual(['Gamma']);
      expect(screen.getByRole('button', { name: 'Done · 2' })).toBeVisible();
    });

    it('un-ticking during the pause cancels the move', async () => {
      vi.mocked(setTaskCompleted).mockImplementation((async (id: string, value: boolean) => ({ data: { id, completed: value }, error: null })) as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS / 2); });
      fireEvent.click(ticked('Alpha'));
      expect(screen.getByTestId('tasks-status')).toHaveTextContent('Kept in Tasks: Alpha');
      await pause();
      await pause();
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
      expect(vi.mocked(setTaskCompleted).mock.calls).toEqual([['a', true], ['a', false]]);
    });

    it('ticking again after an un-tick starts a fresh pause', async () => {
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS * 0.8); });
      fireEvent.click(ticked('Alpha'));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS * 0.8); });
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS * 0.2); });
      expect(openNames()).toEqual(['Beta']);
    });

    it('a refresh that already has the row done does not move it before the pause ends', async () => {
      const { rerender } = view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => {});
      rerender(<ToastProvider><TasksView tasks={[task('a', 'Alpha', 1, { completed_at: '2026-11-17T09:00:00Z' }), task('b', 'Beta', 2)]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
      expect(openNames()).toEqual(['Alpha', 'Beta']);
      expect(ticked('Alpha')).toBeInTheDocument();
      await pause();
      expect(openNames()).toEqual(['Beta']);
      expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
    });

    it('a failure during the pause puts the row back as not done and ends the pause', async () => {
      const answer = deferred<{ data: null; error: { message: string } }>();
      vi.mocked(setTaskCompleted).mockReturnValue(answer.promise as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { vi.advanceTimersByTime(DONE_PAUSE_MS / 2); });
      await act(async () => { answer.resolve({ data: null, error: { message: 'offline' } }); });
      expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t update “Alpha”. Try again.');
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reorder Alpha' })).not.toHaveAttribute('aria-disabled', 'true');
      await pause();
      expect(openNames()).toEqual(['Alpha', 'Beta']);
    });

    it('unmounting during the pause leaves no timer behind', async () => {
      const errors = vi.spyOn(console, 'error');
      const { unmount } = view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => {});
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      await pause();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });
  });

  it('Done is collapsed by default; expanding lists done tasks and un-ticking calls setTaskCompleted(id, false)', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'd', completed: false }, error: null } as never);
    view([task('a', 'Alpha', 1), task('d', 'Old chore', 5, { completed_at: '2026-11-16T09:00:00Z' }), task('l', 'Linked chore', 6, { dayTask: dayTask('l', { completed_at: '2026-11-17T08:00:00Z' }) })]);
    const toggle = screen.getByRole('button', { name: 'Done · 2' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Old chore')).not.toBeInTheDocument();
    expect(openNames()).toEqual(['Alpha']);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const done = within(screen.getByRole('list', { name: 'Done tasks' }));
    expect(done.getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent)).toEqual(['Linked chore', 'Old chore']);
    expect(screen.getByRole('link', { name: /task history/i })).toHaveAttribute('href', '/tasks/history');

    fireEvent.click(done.getByRole('button', { name: 'Mark Old chore incomplete' }));
    await waitFor(() => expect(setTaskCompleted).toHaveBeenCalledWith('d', false));
    expect(openNames()).toEqual(['Alpha', 'Old chore']);
    expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
  });

  it('with only done tasks it says so instead of the first-run empty state', () => {
    view([task('d', 'Old chore', 5, { completed_at: '2026-11-16T09:00:00Z' })]);
    expect(screen.queryByText(/Nothing here yet/)).not.toBeInTheDocument();
    expect(screen.getByText('All done. Type a task above to add another.')).toBeVisible();
  });

  it('follows refreshed tasks from the server', () => {
    const { rerender } = view([task('a', 'Alpha', 1)]);
    rerender(<ToastProvider><TasksView tasks={[task('a', 'Alpha renamed', 1), task('c', 'Gamma', 0)]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
    expect(openNames()).toEqual(['Gamma', 'Alpha renamed']);
  });

  describe('task sheet', () => {
    const rowButton = (name: string) => within(openList()).getByRole('button', { name: new RegExp(`^${name}`) });

    it('tapping a row opens its sheet, and closing returns focus to that row', () => {
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2, { note: 'Bring both forms' })]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      rowButton('Beta').focus();
      fireEvent.click(rowButton('Beta'));
      const sheet = screen.getByRole('dialog', { name: 'Task: Beta' });
      expect(within(sheet).getByLabelText('Task name')).toHaveValue('Beta');
      expect(within(sheet).getByLabelText('Note')).toHaveValue('Bring both forms');
      fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(rowButton('Beta')).toHaveFocus();
    });

    it('a change saved in the sheet shows in the list', async () => {
      vi.mocked(updateTask).mockResolvedValue({ data: row('a', 'Alpha two', 1), error: null } as never);
      view([task('a', 'Alpha', 1)]);
      fireEvent.click(rowButton('Alpha'));
      const name = screen.getByLabelText('Task name');
      fireEvent.change(name, { target: { value: 'Alpha two' } });
      fireEvent.blur(name);
      await waitFor(() => expect(openNames()).toEqual(['Alpha two']));
      expect(updateTask).toHaveBeenCalledWith('a', { name: 'Alpha two' });
    });

    it('deleting in the sheet removes the row, closes the sheet and keeps focus on the page', async () => {
      vi.mocked(deleteTask).mockResolvedValue({ error: null } as never);
      view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(rowButton('Alpha'));
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this task?' })).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(openNames()).toEqual(['Beta']));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toHaveFocus();
    });

    it('a row that is still being saved cannot be opened', () => {
      vi.mocked(createTask).mockReturnValue(new Promise(() => {}) as never);
      view([]);
      add('Call the bank');
      expect(rowButton('Call the bank')).toBeDisabled();
    });

    it('the sheet closes if its task disappears in a refresh', () => {
      const { rerender } = view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(rowButton('Alpha'));
      expect(screen.getByRole('dialog', { name: 'Task: Alpha' })).toBeInTheDocument();
      rerender(<ToastProvider><TasksView tasks={[task('b', 'Beta', 2)]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    describe('opened from a link (?task=<id>)', () => {
      const linked = (tasks: ListTask[], id: string) => render(<ToastProvider><TasksView tasks={tasks} todayKey={TODAY} timeZone="UTC" initialOpenTaskId={id} /></ToastProvider>);
      beforeEach(() => window.history.replaceState(null, '', '/tasks?task=b'));

      it('opens that task’s sheet on load', () => {
        linked([task('a', 'Alpha', 1), task('b', 'Beta', 2)], 'b');
        expect(screen.getByRole('dialog', { name: 'Task: Beta' })).toBeInTheDocument();
        expect(window.location.search).toBe('?task=b');
      });

      it('closing drops the param without adding a history entry, so refresh and Back do not reopen it', () => {
        const length = window.history.length;
        linked([task('a', 'Alpha', 1), task('b', 'Beta', 2)], 'b');
        fireEvent.click(within(screen.getByRole('dialog', { name: 'Task: Beta' })).getByRole('button', { name: 'Done' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(window.location.pathname).toBe('/tasks');
        expect(window.location.search).toBe('');
        expect(window.history.length).toBe(length);
      });

      it('an unknown id opens nothing and drops the param', () => {
        window.history.replaceState(null, '', '/tasks?task=gone');
        linked([task('a', 'Alpha', 1)], 'gone');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(window.location.search).toBe('');
      });
    });
  });

  describe('import, export and history stay reachable', () => {
    const SAMPLE = ['emacs', 'pak karto', 'thesis', 'fix reminders (re;)', 'pending sort to playlists', 'claude api for sorting music?', 'work done yesterday', 'add weeklys for games'].join('\n');
    const openReview = (tasks: ListTask[], text: string) => {
      view(tasks);
      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Import' }));
      fireEvent.change(screen.getByLabelText('Tasks'), { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    };
    const cards = () => screen.queryAllByRole('group', { name: /^Import task \d+/ });

    it('the header has one overflow menu with Import, three exports and History', () => {
      view([task('a', 'Alpha', 1)]);
      expect(screen.queryByRole('link', { name: 'History' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
      openMenu();
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Import', 'Export as text (.txt)', 'Export as Markdown (.md)', 'Export as spreadsheet (.csv)', 'History']);
      expect(screen.getByRole('menuitem', { name: 'History' })).toHaveAttribute('href', '/tasks/history');
    });

    it('exports are disabled when there is nothing to export', () => {
      view([]);
      openMenu();
      expect(screen.getByRole('menuitem', { name: 'Export as Markdown (.md)' })).toBeDisabled();
      expect(screen.getByRole('menuitem', { name: 'Import' })).toBeEnabled();
    });

    it('paste sample -> Review shows 8 cards', () => {
      openReview([], SAMPLE);
      expect(cards()).toHaveLength(8);
      expect(screen.getByRole('button', { name: 'Import 8' })).toBeEnabled();
      expect(within(cards()[3]).getByLabelText('Task name')).toHaveValue('fix reminders (re;)');
    });

    it('removing a card excludes it and the button reads Import 7', async () => {
      vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 7, skipped: 0, invalid: 0, tasks: [] }, error: null } as never);
      openReview([], SAMPLE);
      fireEvent.click(within(cards()[1]).getByRole('button', { name: 'Remove task 2: pak karto' }));
      fireEvent.click(screen.getByRole('button', { name: 'Import 7' }));
      await waitFor(() => expect(importTasks).toHaveBeenCalled());
      const names = vi.mocked(importTasks).mock.calls[0][0].map((item) => item.name);
      expect(names).toHaveLength(7);
      expect(names).not.toContain('pak karto');
    });

    it('a duplicate of an existing task is excluded; imported tasks join the list', async () => {
      vi.mocked(importTasks).mockResolvedValue({ data: { inserted: 1, skipped: 0, invalid: 0, tasks: [row('n1', 'Call plumber', 0)] }, error: null } as never);
      openReview([task('one', 'Buy milk', 1)], 'buy MILK\nCall plumber');
      expect(cards()).toHaveLength(2);
      fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));
      await waitFor(() => expect(importTasks).toHaveBeenCalledWith([{ name: 'Call plumber', effort: null, due_date: null, tags: [], priority: 'normal' }]));
      await waitFor(() => expect(openNames()).toEqual(['Call plumber', 'Buy milk']));
      expect(screen.getByRole('alert')).toHaveTextContent('Imported 1 new · 0 duplicates skipped · 0 invalid.');
    });

    it('reports parse errors above the cards and Back returns to the paste step', () => {
      openReview([], `ok task\n${'x'.repeat(201)}`);
      expect(cards()).toHaveLength(1);
      expect(screen.getByRole('alert')).toHaveTextContent(/exceeds 200/);
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByLabelText('Tasks')).toHaveValue(`ok task\n${'x'.repeat(201)}`);
    });
  });

  describe('tag filter', () => {
    const tagged = () => [task('a', 'Alpha', 1, { tags: ['work'] }), task('b', 'Beta', 2, { tags: ['home'] }), task('c', 'Gamma', 3), task('d', 'Done work', 4, { tags: ['archive'], completed_at: '2026-11-16T09:00:00Z' })];
    const chip = (name: string) => screen.getByRole('button', { name });

    it('shows no chips when no open task has tags', () => {
      view([task('a', 'Alpha', 1), task('d', 'Old', 4, { tags: ['x'], completed_at: '2026-11-16T09:00:00Z' })]);
      expect(screen.queryByRole('group', { name: 'Filter by tag' })).not.toBeInTheDocument();
    });

    it('shows All plus a chip per tag on open tasks only', () => {
      view(tagged());
      const group = screen.getByRole('group', { name: 'Filter by tag' });
      expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', '#home', '#work']);
      expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
    });

    it('selecting a tag narrows the open list, switches reorder off, and All restores it', () => {
      view(tagged());
      fireEvent.click(chip('#work'));
      expect(chip('#work')).toHaveAttribute('aria-pressed', 'true');
      expect(openNames()).toEqual(['Alpha']);
      expect(screen.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
      expect(screen.getByText('Clear the filter to reorder')).toBeVisible();
      fireEvent.click(chip('All'));
      expect(openNames()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(screen.getAllByRole('button', { name: /^Reorder / })).toHaveLength(3);
    });

    it('falls back to All when the selected tag disappears', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      view(tagged());
      fireEvent.click(chip('#work'));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await pause();
      await waitFor(() => expect(openNames()).toEqual(['Beta', 'Gamma']));
      expect(screen.queryByRole('button', { name: '#work' })).not.toBeInTheDocument();
      expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
    });

    it('does not narrow the Done section', () => {
      view(tagged());
      fireEvent.click(chip('#work'));
      expect(screen.getByRole('button', { name: 'Done · 1' })).toBeVisible();
    });

    it('export ignores the tag filter', async () => {
      const blobs: Blob[] = [];
      const createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:tasks'; });
      const revokeObjectURL = vi.fn();
      const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
      Object.assign(URL, { createObjectURL, revokeObjectURL });
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      try {
        view(tagged());
        fireEvent.click(chip('#work'));
        expect(openNames()).toEqual(['Alpha']);
        openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Export as Markdown (.md)' }));
        expect(createObjectURL).toHaveBeenCalledTimes(1);
        expect(click).toHaveBeenCalledTimes(1);
        const text = await new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blobs[0]); });
        // Beta and Gamma are hidden by the #work filter but are still exported.
        expect(text).toContain('Alpha');
        expect(text).toContain('Beta');
        expect(text).toContain('Gamma');
        expect(text).not.toContain('Done work');
      } finally {
        click.mockRestore();
        Object.assign(URL, original);
      }
    });

    it('adding a task while a tag is selected goes back to All so the new row shows first', async () => {
      vi.mocked(createTask).mockResolvedValue({ data: row('n', 'Buy milk', 0), error: null } as never);
      view(tagged());
      fireEvent.click(chip('#work'));
      expect(openNames()).toEqual(['Alpha']);
      add('Buy milk');
      expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
      expect(openNames()).toEqual(['Buy milk', 'Alpha', 'Beta', 'Gamma']);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Mark Buy milk complete' })).toBeEnabled());
      expect(openNames()).toEqual(['Buy milk', 'Alpha', 'Beta', 'Gamma']);
      expect(screen.queryByText('Clear the filter to reorder')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^Reorder / })).toHaveLength(4);
    });
  });
});
