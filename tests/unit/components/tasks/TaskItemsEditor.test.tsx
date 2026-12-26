import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskItemsEditor } from '@/components/tasks/TaskItemsEditor';
import { addTaskItem, deleteTaskItem, reorderTaskItems, updateTaskItem } from '@/actions/task-items';
import type { TaskItem } from '@/types/database';

vi.mock('@/actions/task-items', () => ({ addTaskItem: vi.fn(), updateTaskItem: vi.fn(), deleteTaskItem: vi.fn(), reorderTaskItems: vi.fn() }));

const item = (id: string, name: string, position: number, is_done = false): TaskItem => ({ id, user_id: 'user', task_id: 'a', name, is_done, position, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z' });

function Harness({ initial }: { initial: TaskItem[] }) {
  const [items, setItems] = useState(initial);
  return <TaskItemsEditor taskId="a" items={items} onChange={(update) => setItems(update)} />;
}
const names = () => screen.queryAllByRole('listitem').map((li) => (li.querySelector('textarea') as HTMLTextAreaElement).value);
const addBox = () => screen.getByRole('textbox', { name: 'Add an item' });
const add = (value: string) => { fireEvent.change(addBox(), { target: { value } }); fireEvent.keyDown(addBox(), { key: 'Enter' }); };
const settle = () => act(async () => {});

describe('TaskItemsEditor', () => {
  beforeEach(() => vi.clearAllMocks());

  it('Enter adds the item at the end, clears the box and keeps focus there', async () => {
    vi.mocked(addTaskItem).mockResolvedValue({ data: item('n', 'Socks', 1), error: null } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    addBox().focus();
    add('  Socks ');
    expect(names()).toEqual(['Passport', 'Socks']);
    expect(addBox()).toHaveValue('');
    expect(addBox()).toHaveFocus();
    expect(addTaskItem).toHaveBeenCalledWith('a', 'Socks');
    await settle();
    expect(names()).toEqual(['Passport', 'Socks']);
    expect(screen.getByRole('button', { name: 'Mark Socks done' })).toBeEnabled();
  });

  it('an empty add does nothing', () => {
    render(<Harness initial={[]} />);
    add('   ');
    expect(addTaskItem).not.toHaveBeenCalled();
  });

  it('a failed add takes the row away and gives the text back with Retry', async () => {
    vi.mocked(addTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    add('Socks');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();
    expect(names()).toEqual(['Passport']);
    expect(addBox()).toHaveValue('Socks');
  });

  it('the 51st item is blocked with a message', () => {
    render(<Harness initial={Array.from({ length: 50 }, (_, index) => item(`i${index}`, `Item ${index}`, index))} />);
    add('One too many');
    expect(addTaskItem).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('A task can have up to 50 items.');
    expect(names()).toHaveLength(50);
    expect(addBox()).toHaveValue('One too many');
  });

  it('ticking an item marks it done and saves is_done', async () => {
    vi.mocked(updateTaskItem).mockResolvedValue({ data: item('1', 'Passport', 0, true), error: null } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Passport done' }));
    expect(updateTaskItem).toHaveBeenCalledWith('1', { is_done: true });
    expect(screen.getByRole('button', { name: 'Mark Passport not done' })).not.toHaveAttribute('aria-pressed');
    await settle();
    expect(screen.getByRole('button', { name: 'Mark Passport not done' })).toBeInTheDocument();
  });

  it('a failed tick is undone and reported', async () => {
    vi.mocked(updateTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Passport done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update “Passport”. Try again.');
    expect(screen.getByRole('button', { name: 'Mark Passport done' })).not.toHaveAttribute('aria-pressed');
  });

  it('renaming an item saves the trimmed name on blur', () => {
    vi.mocked(updateTaskItem).mockResolvedValue({ data: item('1', 'Passport and visa', 0), error: null } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    const field = screen.getByRole('textbox', { name: 'Item: Passport' });
    fireEvent.change(field, { target: { value: ' Passport and visa ' } });
    expect(updateTaskItem).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(updateTaskItem).toHaveBeenCalledWith('1', { name: 'Passport and visa' });
    expect(names()).toEqual(['Passport and visa']);
  });

  it('a failed rename keeps the typed name in the field and Retry sends it again', async () => {
    vi.mocked(updateTaskItem).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    const field = screen.getByRole('textbox', { name: 'Item: Passport' });
    fireEvent.change(field, { target: { value: 'Passport and visa' } });
    fireEvent.blur(field);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t rename “Passport”. Your text is still there.');
    expect(screen.getByRole('textbox', { name: 'Item: Passport' })).toHaveValue('Passport and visa');
    vi.mocked(updateTaskItem).mockResolvedValueOnce({ data: item('1', 'Passport and visa', 0), error: null } as never);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(updateTaskItem).toHaveBeenLastCalledWith('1', { name: 'Passport and visa' });
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(names()).toEqual(['Passport and visa']);
  });

  describe('failed renames are kept per item', () => {
    const renameTo = (from: string, to: string) => {
      const field = screen.getByRole('textbox', { name: `Item: ${from}` });
      fireEvent.change(field, { target: { value: to } });
      fireEvent.blur(field);
    };
    const renameAlert = (name: string) => screen.queryAllByRole('alert').find((alert) => alert.textContent?.includes(`Couldn’t rename “${name}”`));

    it('a second row failing does not hide the first row’s alert, and each Retry sends its own row', async () => {
      vi.mocked(updateTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
      render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1)]} />);
      renameTo('Passport', 'Passport and visa');
      await waitFor(() => expect(renameAlert('Passport')).toBeDefined());
      renameTo('Socks', 'Wool socks');
      await waitFor(() => expect(renameAlert('Socks')).toBeDefined());
      expect(renameAlert('Passport')).toBeDefined();
      expect(screen.getByRole('textbox', { name: 'Item: Passport' })).toHaveValue('Passport and visa');
      expect(screen.getByRole('textbox', { name: 'Item: Socks' })).toHaveValue('Wool socks');

      vi.mocked(updateTaskItem).mockResolvedValue({ data: item('1', 'Passport and visa', 0), error: null } as never);
      fireEvent.click(within(renameAlert('Passport')!).getByRole('button', { name: 'Retry' }));
      expect(updateTaskItem).toHaveBeenLastCalledWith('1', { name: 'Passport and visa' });
      await settle();
      expect(renameAlert('Passport')).toBeUndefined();
      expect(renameAlert('Socks')).toBeDefined();
    });

    it('deleting a row with a failed rename takes its alert away', async () => {
      vi.mocked(updateTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
      vi.mocked(deleteTaskItem).mockResolvedValue({ error: null } as never);
      render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1)]} />);
      renameTo('Passport', 'Passport and visa');
      await waitFor(() => expect(renameAlert('Passport')).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: 'Delete item: Passport' }));
      await settle();
      expect(renameAlert('Passport')).toBeUndefined();
    });
  });

  it('a failed add keeps its Retry when another change fails too', async () => {
    vi.mocked(addTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    vi.mocked(updateTaskItem).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    add('Socks');
    await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Passport done' }));
    await screen.findByText('Couldn’t update “Passport”. Try again.');
    expect(screen.getByText('That item didn’t save. Your text is back in the box.')).toBeVisible();
    vi.mocked(addTaskItem).mockResolvedValue({ data: item('n', 'Socks', 1), error: null } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(addTaskItem).toHaveBeenLastCalledWith('a', 'Socks');
    await settle();
    expect(names()).toEqual(['Passport', 'Socks']);
  });

  it('an emptied item name is not saved; the saved name comes back', () => {
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    const field = screen.getByRole('textbox', { name: 'Item: Passport' });
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.blur(field);
    expect(updateTaskItem).not.toHaveBeenCalled();
    expect(names()).toEqual(['Passport']);
  });

  it('deleting an item removes it and calls deleteTaskItem', async () => {
    vi.mocked(deleteTaskItem).mockResolvedValue({ error: null } as never);
    render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete item: Passport' }));
    expect(names()).toEqual(['Socks']);
    expect(deleteTaskItem).toHaveBeenCalledWith('1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete item: Socks' })).toHaveFocus());
  });

  it('a failed delete puts the item back where it was', async () => {
    vi.mocked(deleteTaskItem).mockResolvedValue({ error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete item: Passport' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t delete “Passport”. Try again.');
    expect(names()).toEqual(['Passport', 'Socks']);
  });

  it('Reorder swaps delete for move controls, and moving saves the whole order', async () => {
    vi.mocked(reorderTaskItems).mockResolvedValue({ data: ['2', '1', '3'], error: null } as never);
    render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1), item('3', 'Charger', 2)]} />);
    expect(screen.queryByRole('button', { name: 'Move Socks up' })).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Reorder' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Delete item: Socks' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move Socks up' }));
    expect(names()).toEqual(['Socks', 'Passport', 'Charger']);
    expect(reorderTaskItems).toHaveBeenCalledWith('a', ['2', '1', '3']);
    // Already first: the control stays focusable but does nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Move Socks up' }));
    expect(screen.getByRole('button', { name: 'Move Socks up' })).toHaveAttribute('aria-disabled', 'true');
    expect(reorderTaskItems).toHaveBeenCalledTimes(1);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Move Passport down' }));
    expect(reorderTaskItems).toHaveBeenLastCalledWith('a', ['2', '3', '1']);
    await settle();
  });

  it('a failed move restores the order', async () => {
    vi.mocked(reorderTaskItems).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Socks up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the new order. Try again.');
    expect(names()).toEqual(['Passport', 'Socks']);
  });

  it('a move made while an order is being saved is sent after it, and a failure goes back to the last saved order', async () => {
    const answers: Array<(value: unknown) => void> = [];
    vi.mocked(reorderTaskItems).mockImplementation((() => new Promise((resolve) => { answers.push(resolve); })) as never);
    render(<Harness initial={[item('1', 'Passport', 0), item('2', 'Socks', 1), item('3', 'Charger', 2)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Charger up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Charger up' }));
    expect(names()).toEqual(['Charger', 'Passport', 'Socks']);
    expect(reorderTaskItems).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]({ data: ['1', '3', '2'], error: null }));
    expect(vi.mocked(reorderTaskItems).mock.calls).toEqual([['a', ['1', '3', '2']], ['a', ['3', '1', '2']]]);
    await act(async () => answers[1]({ data: null, error: { message: 'offline' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t save the new order. Try again.');
    expect(names()).toEqual(['Passport', 'Charger', 'Socks']);
  });

  it('an older rename that fails after a newer one saved is not reported', async () => {
    const answers: Array<(value: unknown) => void> = [];
    vi.mocked(updateTaskItem).mockImplementation((() => new Promise((resolve) => { answers.push(resolve); })) as never);
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    const renameTo = (value: string) => { const field = screen.getByRole('textbox', { name: /^Item:/ }); fireEvent.change(field, { target: { value } }); fireEvent.blur(field); };
    renameTo('Passport and visa');
    renameTo('Passport, visa');
    await act(async () => answers[1]({ data: null, error: null }));
    await act(async () => answers[0]({ data: null, error: { message: 'offline' } }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(names()).toEqual(['Passport, visa']);
  });

  it('Reorder is only offered when there are at least two items', () => {
    render(<Harness initial={[item('1', 'Passport', 0)]} />);
    expect(screen.queryByRole('button', { name: 'Reorder' })).not.toBeInTheDocument();
  });
});
