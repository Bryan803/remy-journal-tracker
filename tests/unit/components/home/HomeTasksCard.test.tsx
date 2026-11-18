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

  it('a failed add removes the temporary row and gives the text back', async () => {
    vi.mocked(createTasks).mockResolvedValue({ data: null, error: new Error('nope') } as never);
    card([task('a', 'Alpha', 1)]);
    fireEvent.change(box(), { target: { value: 'Call the bank' } });
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(names()).toEqual(['Alpha']);
    expect(box()).toHaveValue('Call the bank');
  });

  it('ticking calls setTaskCompleted and the row leaves the card', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: { id: 'a', completed: true }, error: null } as never);
    card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    expect(setTaskCompleted).toHaveBeenCalledWith('a', true);
    expect(names()).toEqual(['Beta']);
  });

  it('a failed tick puts the row back and shows a toast', async () => {
    vi.mocked(setTaskCompleted).mockResolvedValue({ data: null, error: new Error('nope') } as never);
    card([task('a', 'Alpha', 1)]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
    expect(names()).toEqual(['Alpha']);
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

    it('forgets a confirmed tick once fresh tasks arrive, so a reopened task shows again', async () => {
      vi.mocked(setTaskCompleted).mockResolvedValue({ error: null } as never);
      const { rerender } = render(view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' })); });
      rerender(view([task('b', 'Beta', 2)]));
      expect(names()).toEqual(['Beta']);
      // Reopened elsewhere (e.g. from Done on the Tasks page): the next refresh brings it back.
      rerender(view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]));
      expect(names()).toEqual(['Alpha', 'Beta']);
    });

    it('keeps an in-flight tick hidden through a refresh', async () => {
      const pending = deferred<{ error: null }>();
      vi.mocked(setTaskCompleted).mockReturnValue(pending.promise as never);
      const { rerender } = render(view([task('a', 'Alpha', 1), task('b', 'Beta', 2)]));
      fireEvent.click(screen.getByRole('button', { name: 'Mark Alpha complete' }));
      rerender(view([task('a', 'Alpha', 1), task('b', 'Beta', 2), task('c', 'Gamma', 3)]));
      expect(names()).toEqual(['Beta', 'Gamma']);
      await act(async () => { pending.resolve({ error: null }); });
      expect(names()).toEqual(['Beta', 'Gamma']);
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

    it('ticking a focused row moves focus to the next row’s tick and announces it', async () => {
      card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      tick('Alpha').focus();
      fireEvent.click(tick('Alpha'));
      expect(tick('Beta')).toHaveFocus();
      expect(live()).toHaveTextContent('Moved to Done: Alpha');
      await act(async () => {});
    });

    it('ticking the focused last row moves focus to the previous row', async () => {
      card([task('a', 'Alpha', 1), task('b', 'Beta', 2)]);
      tick('Beta').focus();
      fireEvent.click(tick('Beta'));
      expect(tick('Alpha')).toHaveFocus();
      await act(async () => {});
    });

    it('ticking the only focused row moves focus to the card heading', async () => {
      card([task('a', 'Alpha', 1)]);
      tick('Alpha').focus();
      fireEvent.click(tick('Alpha'));
      expect(screen.getByRole('heading', { name: 'Tasks' })).toHaveFocus();
      await act(async () => {});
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
