import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeTasksCard } from '@/components/home/HomeTasksCard';
import { ToastProvider } from '@/components/ui';
import { createTasks, setTaskCompleted } from '@/actions/tasks';
import type { ListTask } from '@/lib/tasks/list';
import type { DayTask, Task } from '@/types/database';

const push = vi.fn();
vi.mock('@/actions/tasks', () => ({ createTasks: vi.fn(), setTaskCompleted: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const TODAY = '2026-11-17';

const row = (id: string, name: string, rank: number, overrides: Partial<Task> = {}): Task => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });
const task = (id: string, name: string, rank: number, overrides: Partial<ListTask> = {}): ListTask => ({ ...row(id, name, rank), items: [], dayTask: null, ...overrides });
const dayTask = (sourceId: string, overrides: Partial<DayTask> = {}): DayTask => ({ id: `day-${sourceId}`, user_id: 'user', name: 'x', task_date: TODAY, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: sourceId, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });

const card = (tasks: ListTask[], dayTaskIds: string[] = []) => render(<ToastProvider><HomeTasksCard tasks={tasks} dayTaskIds={dayTaskIds} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
const list = () => screen.queryByRole('list', { name: 'Open tasks' });
const names = () => (list() ? within(list()!).getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent) : []);
const box = () => screen.getByRole('textbox', { name: 'Add a task' });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

describe('HomeTasksCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('has a Tasks heading and an "All tasks" link to the full list', () => {
    card([task('a', 'Alpha', 1)]);
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'All tasks' })).toHaveAttribute('href', '/tasks');
  });

  it('shows at most the first 5 open tasks in list order, skipping done ones', () => {
    card([
      task('g', 'G', 7), task('a', 'A', 1), task('b', 'B', 2), task('done', 'Done', 0, { completed_at: '2026-11-16T10:00:00Z' }),
      task('c', 'C', 3), task('d', 'D', 4), task('e', 'E', 5), task('f', 'F', 6),
    ]);
    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('omits a task whose day task is already in the day-task list', () => {
    card([task('a', 'Alpha', 1, { dayTask: dayTask('a') }), task('b', 'Beta', 2, { dayTask: dayTask('b', { task_date: '2026-11-20' }) })], ['day-a']);
    expect(names()).toEqual(['Beta']);
  });

  it('quick add calls createTasks and puts the new task at the top', async () => {
    const pending = deferred<{ data: Task[] | null; error: null }>();
    vi.mocked(createTasks).mockReturnValue(pending.promise as never);
    card([task('a', 'Alpha', 1)]);
    fireEvent.change(box(), { target: { value: 'Call the bank' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(createTasks).toHaveBeenCalledWith(['Call the bank']);
    expect(names()).toEqual(['Call the bank', 'Alpha']);
    await act(async () => { pending.resolve({ data: [row('new', 'Call the bank', 0)], error: null }); });
    expect(names()).toEqual(['Call the bank', 'Alpha']);
    expect(screen.getByRole('button', { name: 'Mark Call the bank complete' })).toBeEnabled();
  });

  describe('adding past the 5-row cap', () => {
    const five = () => [task('a', 'A', 1), task('b', 'B', 2), task('c', 'C', 3), task('d', 'D', 4), task('e', 'E', 5), task('f', 'F', 6)];
    const tick = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: `Mark ${name} complete` })); }); };
    const addTask = async (name: string, created: Task) => {
      const pending = deferred<{ data: Task[] | null; error: null }>();
      vi.mocked(createTasks).mockReturnValue(pending.promise as never);
      fireEvent.change(box(), { target: { value: name } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      return async () => { await act(async () => { pending.resolve({ data: [created], error: null }); }); };
    };
    beforeEach(() => vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never));

    it('with all 5 shown rows ticked, a new task still shows, before and after the add confirms', async () => {
      card(five());
      for (const name of ['A', 'B', 'C', 'D', 'E']) await tick(name);
      const confirm = await addTask('New one', row('new', 'New one', -1));
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
      await confirm();
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
    });

    it('with 4 rows ticked, adding keeps the open row and shows the new task', async () => {
      card(five());
      for (const name of ['A', 'B', 'C', 'D']) await tick(name);
      const confirm = await addTask('New one', row('new', 'New one', -1));
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
      await confirm();
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
    });

    it('a refresh that delivers the new row before its add answers still shows it', async () => {
      const view = (tasks: ListTask[]) => <ToastProvider><HomeTasksCard tasks={tasks} dayTaskIds={[]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>;
      const { rerender } = render(view(five()));
      for (const name of ['A', 'B', 'C', 'D', 'E']) await tick(name);
      const confirm = await addTask('New one', row('new', 'New one', -1));
      rerender(view([task('new', 'New one', -1), ...five()]));
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
      await confirm();
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
    });

    it('ticking a newly added row does not drop an existing open row', async () => {
      card(five());
      for (const name of ['A', 'B', 'C', 'D']) await tick(name);
      await (await addTask('New one', row('new', 'New one', -1)))();
      await tick('New one');
      expect(names()).toEqual(['New one', 'A', 'B', 'C', 'D', 'E']);
    });
  });

  it('a failed add removes the temporary row and gives the text back', async () => {
    vi.mocked(createTasks).mockResolvedValue({ data: null, error: new Error('nope') } as never);
    card([task('a', 'Alpha', 1)]);
    fireEvent.change(box(), { target: { value: 'Call the bank' } });
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(names()).toEqual(['Alpha']);
    expect(box()).toHaveValue('Call the bank');
  });

  it('ticking calls setTaskCompleted and the row stays in place, done, with the sigil drawn', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'a', completed: true }, error: null } as never);
    card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    expect(setTaskCompleted).toHaveBeenCalledWith('a', true);
    expect(names()).toEqual(['Alpha', 'Beta']);
    const done = screen.getByRole('button', { name: 'Mark Alpha incomplete' });
    expect(done.querySelector('.status-mark--done .status-mark__sigil')).not.toBeNull();
  });

  it('keeps the same tick control mounted as it flips to done, so the sigil animates in place', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
    card([task('a', 'Alpha', 1)]);
    const control = screen.getByRole('button', { name: 'Mark Alpha complete' });
    const mark = control.querySelector('.status-mark');
    await act(async () => { fireEvent.click(control); });
    expect(control).toBeInTheDocument();
    expect(control.querySelector('.status-mark')).toBe(mark);
    expect(mark).toHaveClass('status-mark--done');
  });

  it('a ticked linked yes/no task stays in place showing the done mark', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
    card([task('a', 'Alpha', 1, { dayTask: dayTask('a', { task_date: '2026-11-20' }) }), task('b', 'Beta', 2)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    expect(names()).toEqual(['Alpha', 'Beta']);
    expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' }).querySelector('.status-mark__sigil')).not.toBeNull();
  });

  it('tapping a done row again unticks it, and it stays in place as open', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
    card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' })); });
    expect(setTaskCompleted).toHaveBeenLastCalledWith('a', false);
    expect(names()).toEqual(['Alpha', 'Beta']);
    expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeVisible();
  });

  it('a failed tick puts the row back and shows a toast', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: null, error: new Error('nope') } as never);
    card([task('a', 'Alpha', 1)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    expect(names()).toEqual(['Alpha']);
    expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeVisible();
    expect(screen.getByText('Couldn’t update “Alpha”. Try again.')).toBeVisible();
  });

  it('a failed untick leaves the row done and shows a toast', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValueOnce({ error: null } as never).mockResolvedValueOnce({ error: new Error('nope') } as never);
    card([task('a', 'Alpha', 1)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' })); });
    expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toBeVisible();
    expect(screen.getByText('Couldn’t update “Alpha”. Try again.')).toBeVisible();
  });

  it('a scheduled tracked task links to its day instead of ticking', () => {
    card([task('a', 'Water', 1, { dayTask: dayTask('a', { type: 'track', target_value: 8, current_value: 3, task_date: '2026-11-20' }) })]);
    expect(screen.getByRole('link', { name: /Water: 3 \/ 8\. Open on its day/ })).toHaveAttribute('href', '/day/2026-11-20');
  });

  it('tapping a task name opens that task on the Tasks page', () => {
    card([task('a b', 'Alpha', 1)]);
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
    expect(push).toHaveBeenCalledWith('/tasks?task=a%20b');
  });

  it('a failed load says so instead of "No open tasks.", keeping the add box', () => {
    render(<ToastProvider><HomeTasksCard tasks={[]} loadError dayTaskIds={[]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
    expect(screen.getByText('Couldn’t load your tasks. Refresh to try again.')).toBeVisible();
    expect(screen.queryByText('No open tasks.')).toBeNull();
    expect(box()).toBeVisible();
  });

  describe('ticked rows after a refresh', () => {
    const view = (tasks: ListTask[]) => <ToastProvider><HomeTasksCard tasks={tasks} dayTaskIds={[]} todayKey={TODAY} timeZone="UTC" /></ToastProvider>;

    it('keeps a ticked row in its slot when fresh data no longer lists it as open', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      const { rerender } = render(view([task('a', 'Alpha', 1), task('b', 'Beta', 2), task('c', 'Gamma', 3)]));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Beta complete' })); });
      rerender(view([task('a', 'Alpha', 1), task('c', 'Gamma', 3)]));
      expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(screen.getByRole('button', { name: 'Mark Beta incomplete' })).toBeVisible();
      rerender(view([task('a', 'Alpha', 1), task('b', 'Beta', 2, { completed_at: '2026-11-17T09:00:00Z' }), task('c', 'Gamma', 3)]));
      expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(screen.getByRole('button', { name: 'Mark Beta incomplete' })).toBeVisible();
    });

    it('keeps an in-flight tick in place and done through a refresh', async () => {
      const pending = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValue(pending.promise as never);
      const { rerender } = render(view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      rerender(view([task('b', 'Beta', 2), task('c', 'Gamma', 3)]));
      expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
      expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toBeVisible();
      await act(async () => { pending.resolve({ error: null }); });
      expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    });

    it('a second tap while the save is on its way unticks, and is sent once the first answers', async () => {
      const first = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValueOnce(first.promise as never).mockResolvedValue({ error: null } as never);
      card([task('a', 'Alpha', 1)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' }));
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeVisible();
      expect(setTaskCompleted).toHaveBeenCalledTimes(1);
      await act(async () => { first.resolve({ error: null }); });
      expect(setTaskCompleted).toHaveBeenCalledTimes(2);
      expect(setTaskCompleted).toHaveBeenLastCalledWith('a', false);
      expect(names()).toEqual(['Alpha']);
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeVisible();
    });

    it('tick, untick, tick while the save is on its way sends nothing more', async () => {
      const first = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValueOnce(first.promise as never).mockResolvedValue({ error: null } as never);
      card([task('a', 'Alpha', 1)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      await act(async () => { first.resolve({ error: null }); });
      expect(setTaskCompleted).toHaveBeenCalledTimes(1);
      expect(setTaskCompleted).toHaveBeenCalledWith('a', true);
      expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toBeVisible();
    });

    it('a failure with a tap queued reverts to the server state and drops the queued tap', async () => {
      const second = deferred<{ error: Error }>();
      vi.mocked(setTaskCompleted).mockResolvedValueOnce({ error: null } as never).mockReturnValueOnce(second.promise as never).mockResolvedValue({ error: null } as never);
      card([task('a', 'Alpha', 1)]);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
      // The server now has it done. Untick (this save fails), then tap twice more while it is on its way.
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' }));
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toBeVisible();
      await act(async () => { second.resolve({ error: new Error('nope') }); });
      expect(setTaskCompleted).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toBeVisible();
      expect(screen.getByText('Couldn’t update “Alpha”. Try again.')).toBeVisible();
    });

    it('a ticked row keeps its slot and the card stays at 5 rows when higher-ranked tasks arrive', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, index) => task(name.toLowerCase(), name, index + 1));
      const { rerender } = render(view(six));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark E complete' })); });
      rerender(view([task('x', 'X', -2), task('y', 'Y', -1), ...six.filter((t) => t.id !== 'e')]));
      expect(names()).toEqual(['X', 'Y', 'A', 'B', 'E']);
      expect(screen.getByRole('button', { name: 'Mark E incomplete' })).toBeVisible();
    });

    it('keeps two different rows ticked in quick succession both done', async () => {
      const first = deferred<{ error: null }>();
      const second = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValueOnce(first.promise as never).mockReturnValueOnce(second.promise as never);
      card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Beta complete' }));
      expect(setTaskCompleted).toHaveBeenCalledWith('a', true);
      expect(setTaskCompleted).toHaveBeenCalledWith('b', true);
      await act(async () => { second.resolve({ error: null }); first.resolve({ error: null }); });
      expect(names()).toEqual(['Alpha', 'Beta']);
      expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Mark Beta incomplete' })).toBeVisible();
    });

    it('does not pull in a replacement row when a ticked row leaves the server list', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, index) => task(name.toLowerCase(), name, index + 1));
      const { rerender } = render(view(six));
      expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark C complete' })); });
      rerender(view(six.filter((t) => t.id !== 'c')));
      expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
    });

    it('keeps a ticked linked task even if its day task joins the day list', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      const tasks = [task('a', 'Alpha', 1, { dayTask: dayTask('a', { task_date: '2026-11-20' }) }), task('b', 'Beta', 2)];
      const { rerender } = render(view(tasks));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
      rerender(<ToastProvider><HomeTasksCard tasks={tasks} dayTaskIds={['day-a']} todayKey={TODAY} timeZone="UTC" /></ToastProvider>);
      expect(names()).toEqual(['Alpha', 'Beta']);
    });
  });

  it('shows "No open tasks." with the add box still there', () => {
    card([task('done', 'Done', 0, { completed_at: '2026-11-16T10:00:00Z' })]);
    expect(screen.getByText('No open tasks.')).toBeVisible();
    expect(box()).toBeVisible();
  });

  it('does not focus any input on mount', () => {
    card([task('a', 'Alpha', 1)]);
    expect(document.activeElement).toBe(document.body);
  });

  describe('accessibility', () => {
    const live = () => screen.getByTestId('home-tasks-status');
    const tick = (name: string) => screen.getByRole('button', { name: `Mark ${name} complete` });
    beforeEach(() => vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never));

    it('ticking a focused row keeps focus on its tick and announces it', async () => {
      card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      tick('Alpha').focus();
      await act(async () => { fireEvent.click(tick('Alpha')); });
      expect(screen.getByRole('button', { name: 'Mark Alpha incomplete' })).toHaveFocus();
      expect(live()).toHaveTextContent('Completed: Alpha');
    });

    it('unticking announces it', async () => {
      card([task('a', 'Alpha', 1)]);
      await act(async () => { fireEvent.click(tick('Alpha')); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha incomplete' })); });
      expect(live()).toHaveTextContent('Marked not done: Alpha');
    });

    it('does not move focus when it was elsewhere', async () => {
      card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      box().focus();
      fireEvent.click(tick('Alpha'));
      expect(box()).toHaveFocus();
      await act(async () => {});
    });

    it('announces a saved add', async () => {
      vi.mocked(createTasks).mockResolvedValue({ data: [row('n1', 'One', -2), row('n2', 'Two', -1)], error: null } as never);
      card([]);
      fireEvent.change(box(), { target: { value: 'One\nTwo' } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      await act(async () => {});
      expect(live()).toHaveTextContent('Added 2 tasks');
    });

    it('announces a single add by name', async () => {
      vi.mocked(createTasks).mockResolvedValue({ data: [row('n1', 'Call the bank', -1)], error: null } as never);
      card([]);
      fireEvent.change(box(), { target: { value: 'Call the bank' } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      await act(async () => {});
      expect(live()).toHaveTextContent('Added “Call the bank”');
    });
  });
});
