import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskSheet } from '@/components/tasks/TaskSheet';
import { ToastProvider } from '@/components/ui';
import { deleteTask, scheduleTask, unscheduleTask, updateTask } from '@/actions/tasks';
import { addTaskItem, updateTaskItem } from '@/actions/task-items';
import { getListTaskStatus, type ListTask } from '@/lib/tasks/list';
import type { DayTask } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ updateTask: vi.fn(), deleteTask: vi.fn(), scheduleTask: vi.fn(), rescheduleTask: vi.fn(), unscheduleTask: vi.fn() }));
vi.mock('@/actions/task-items', () => ({ addTaskItem: vi.fn(), updateTaskItem: vi.fn(), deleteTaskItem: vi.fn(), reorderTaskItems: vi.fn() }));

const TODAY = '2026-11-17';
const task = (overrides: Partial<ListTask> = {}): ListTask => ({ id: 'a', user_id: 'user', name: 'Alpha', effort: null, rank: 1, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', items: [], dayTask: null, ...overrides });
const dayTask = (overrides: Partial<DayTask> = {}): DayTask => ({ id: 'day-a', user_id: 'user', name: 'Alpha', task_date: '2026-11-19', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 'a', created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });

function open(value: ListTask = task()) {
  const handlers = { onClose: vi.fn(), onChanged: vi.fn(), onDeleted: vi.fn() };
  render(<ToastProvider><TaskSheet task={value} status={getListTaskStatus(value, TODAY, 'UTC')} todayKey={TODAY} {...handlers} /></ToastProvider>);
  return handlers;
}
// Echo the patch back, as the server does.
const saveOk = () => vi.mocked(updateTask).mockImplementation((async (_id: string, patch: object) => ({ data: { ...task(), ...patch }, error: null })) as never);
const settle = () => act(async () => {});
/** The footer's visible status (the way out of a blocked close), not the hidden move announcer. */
const leaveStatus = () => screen.getAllByRole('status').find((element) => element.dataset.testid !== 'task-sheet-status')!;
interface Deferred { promise: Promise<unknown>; resolve: (value: unknown) => void; done: boolean }
function deferred(): Deferred {
  const self = { done: false } as Deferred;
  self.promise = new Promise((resolve) => { self.resolve = (value) => { self.done = true; resolve(value); }; });
  return self;
}

describe('TaskSheet', () => {
  beforeEach(() => { vi.clearAllMocks(); saveOk(); });

  it('shows the task in a dialog without putting focus in a text field', () => {
    open(task({ note: 'Bring both forms' }));
    const dialog = screen.getByRole('dialog', { name: 'Task: Alpha' });
    expect(within(dialog).getByLabelText('Task name')).toHaveValue('Alpha');
    expect(within(dialog).getByLabelText('Note')).toHaveValue('Bring both forms');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).not.toBeInstanceOf(HTMLTextAreaElement);
    expect(document.activeElement).not.toBeInstanceOf(HTMLInputElement);
  });

  it('renaming saves only the name, on blur, and reports the changed task', async () => {
    const { onChanged } = open();
    const name = screen.getByLabelText('Task name');
    fireEvent.change(name, { target: { value: '  Alpha two ' } });
    expect(updateTask).not.toHaveBeenCalled();
    fireEvent.blur(name);
    expect(updateTask).toHaveBeenCalledTimes(1);
    expect(updateTask).toHaveBeenCalledWith('a', { name: 'Alpha two' });
    await settle();
    expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a', name: 'Alpha two', items: [], dayTask: null }));
  });

  it('an emptied name is not saved; the saved name comes back', () => {
    open();
    const name = screen.getByLabelText('Task name');
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.blur(name);
    expect(updateTask).not.toHaveBeenCalled();
    expect(name).toHaveValue('Alpha');
  });

  it('editing the note saves only the note, on blur', async () => {
    open();
    const note = screen.getByLabelText('Note');
    fireEvent.change(note, { target: { value: 'Bring both forms' } });
    fireEvent.blur(note);
    expect(updateTask).toHaveBeenCalledWith('a', { note: 'Bring both forms' });
    await settle();
  });

  it('clearing the note saves null', async () => {
    open(task({ note: 'old' }));
    const note = screen.getByLabelText('Note');
    fireEvent.change(note, { target: { value: ' ' } });
    fireEvent.blur(note);
    expect(updateTask).toHaveBeenCalledWith('a', { note: null });
    await settle();
  });

  it('a note over 2000 characters shows the limit inline and is not saved', () => {
    open();
    const note = screen.getByLabelText('Note');
    fireEvent.change(note, { target: { value: 'x'.repeat(2003) } });
    fireEvent.blur(note);
    expect(screen.getByRole('alert')).toHaveTextContent('Notes can be up to 2,000 characters. Shorten this one by 3 to save it.');
    expect(note).toHaveAttribute('aria-invalid', 'true');
    expect(updateTask).not.toHaveBeenCalled();
  });

  it('a note of exactly 2000 characters after trimming saves', async () => {
    open();
    const note = screen.getByLabelText('Note');
    fireEvent.change(note, { target: { value: `  ${'x'.repeat(2000)}  ` } });
    fireEvent.blur(note);
    expect(updateTask).toHaveBeenCalledWith('a', { note: 'x'.repeat(2000) });
    await settle();
  });

  it('changing the due date saves only the due date', async () => {
    open();
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-11-20' } });
    expect(updateTask).toHaveBeenCalledWith('a', { due_date: '2026-11-20' });
    await settle();
  });

  it('clearing the due date saves null', async () => {
    open(task({ due_date: '2026-11-20' }));
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '' } });
    expect(updateTask).toHaveBeenCalledWith('a', { due_date: null });
    await settle();
  });

  it('choosing a priority saves only the priority', async () => {
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(updateTask).toHaveBeenCalledWith('a', { priority: 'high' });
    await settle();
  });

  it('adding and removing a tag saves only the tags', async () => {
    open(task({ tags: ['home'] }));
    const input = screen.getByLabelText('Add tag');
    fireEvent.change(input, { target: { value: 'Work' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(updateTask).toHaveBeenLastCalledWith('a', { tags: ['home', 'work'] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag home' }));
    // Saves go one at a time: the removal is sent once the add has been answered.
    await settle();
    expect(updateTask).toHaveBeenLastCalledWith('a', { tags: ['work'] });
    expect(updateTask).toHaveBeenCalledTimes(2);
  });

  it('a failed save keeps what was typed and Retry sends it again', async () => {
    vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
    const { onChanged } = open();
    const name = screen.getByLabelText('Task name');
    fireEvent.change(name, { target: { value: 'Alpha two' } });
    fireEvent.blur(name);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('That change didn’t save.');
    expect(name).toHaveValue('Alpha two');
    expect(onChanged).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(updateTask).toHaveBeenCalledTimes(2);
    expect(updateTask).toHaveBeenLastCalledWith('a', { name: 'Alpha two' });
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Alpha two' }));
  });

  it('Done saves a field still being edited, then closes', async () => {
    const { onClose } = open();
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'half typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(updateTask).toHaveBeenCalledWith('a', { note: 'half typed' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('Escape also saves a field still being edited', async () => {
    const { onClose } = open();
    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Alpha two' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(updateTask).toHaveBeenCalledWith('a', { name: 'Alpha two' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  describe('closing', () => {
    it('with nothing changed closes without saving', async () => {
      const { onClose } = open();
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updateTask).not.toHaveBeenCalled();
    });

    it('stays open while the save is on its way, shows Saving… and cannot be fired twice', async () => {
      const pending = deferred();
      vi.mocked(updateTask).mockImplementationOnce((() => pending.promise) as never);
      const { onClose } = open();
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'half typed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      const busy = screen.getByRole('button', { name: /Saving…/ });
      expect(busy).toBeDisabled();
      fireEvent.click(busy);
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await settle();
      expect(onClose).not.toHaveBeenCalled();
      expect(updateTask).toHaveBeenCalledTimes(1);
      await act(async () => pending.resolve({ data: { ...task(), note: 'half typed' }, error: null }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updateTask).toHaveBeenCalledTimes(1);
    });

    it('a failed save on close keeps the sheet open with the text, Retry, and a way to leave anyway', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      const { onClose } = open();
      const note = screen.getByLabelText('Note');
      fireEvent.change(note, { target: { value: 'half typed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('That change didn’t save.');
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Task: Alpha' })).toBeInTheDocument();
      expect(note).toHaveValue('half typed');
      expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
      expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a failed save on Escape also keeps the sheet open', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      const { onClose } = open();
      fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Alpha two' } });
      fireEvent.keyDown(document, { key: 'Escape' });
      await screen.findByRole('alert');
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Task name')).toHaveValue('Alpha two');
    });

    it('waits for a save already on its way before closing', async () => {
      const pending = deferred();
      vi.mocked(updateTask).mockImplementationOnce((() => pending.promise) as never);
      const { onClose } = open();
      const name = screen.getByLabelText('Task name');
      fireEvent.change(name, { target: { value: 'Alpha two' } });
      fireEvent.blur(name);
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await settle();
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => pending.resolve({ data: { ...task(), name: 'Alpha two' }, error: null }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      // The name was already on its way: closing does not send it a second time.
      expect(updateTask).toHaveBeenCalledTimes(1);
    });

    it('an over-long note blocks closing with its limit error and offers to leave anyway', async () => {
      const { onClose } = open();
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'x'.repeat(2003) } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await settle();
      expect(onClose).not.toHaveBeenCalled();
      expect(updateTask).not.toHaveBeenCalled();
      expect(screen.getByText(/Shorten this one by 3 to save it\./)).toBeVisible();
      // Announced to screen readers, not just shown.
      expect(leaveStatus()).toHaveTextContent('The note is too long to save.');
      expect(within(leaveStatus()).getByRole('button', { name: 'Close without saving' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a close-time save that never answers offers "Close without saving" after a short wait', async () => {
      vi.useFakeTimers();
      try {
        vi.mocked(updateTask).mockImplementationOnce((() => new Promise(() => {})) as never);
        const { onClose } = open();
        fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'half typed' } });
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
        expect(screen.getByRole('button', { name: /Saving…/ })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Close without saving' })).not.toBeInTheDocument();
        await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
        expect(leaveStatus()).toHaveTextContent('Still saving. Closing now may lose the change.');
        fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
        expect(onClose).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('if a save throws after it was sent, later saves still go out and closing is not stuck', async () => {
      const { onChanged, onClose } = open();
      onChanged.mockImplementationOnce(() => { throw new Error('boom'); });
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));
      await settle();
      fireEvent.click(screen.getByRole('radio', { name: 'Low' }));
      await settle();
      expect(updateTask).toHaveBeenCalledTimes(2);
      expect(updateTask).toHaveBeenLastCalledWith('a', { priority: 'low' });
      onChanged.mockImplementationOnce(() => { throw new Error('boom'); });
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'half typed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await settle();
      expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('if typing keeps outrunning the close-time saves, it says so and offers to leave', async () => {
      let count = 0;
      vi.mocked(updateTask).mockImplementation((async (_id: string, patch: object) => {
        // Something new is typed while every save is on its way.
        fireEvent.change(screen.getByLabelText('Note'), { target: { value: `typed ${++count}` } });
        return { data: { ...task(), ...patch }, error: null };
      }) as never);
      const { onClose } = open();
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'typed 0' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled());
      expect(onClose).not.toHaveBeenCalled();
      expect(leaveStatus()).toHaveTextContent('Closing now loses the unsaved change.');
      fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    describe('an item typed in "Add an item" but not sent', () => {
      const savedItem = (name: string) => ({ data: { id: 'i1', user_id: 'user', task_id: 'a', name, is_done: false, position: 0, created_at: '', updated_at: '' }, error: null });
      const typeItem = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Add an item' }), { target: { value } });

      it('Done adds it first, then closes', async () => {
        const pending = deferred();
        vi.mocked(addTaskItem).mockImplementationOnce((() => pending.promise) as never);
        const onClose = vi.fn();
        const onChanged = vi.fn();
        // The parent feeds each change back in, as the Tasks page does.
        function Live() {
          const [current, setCurrent] = useState(task());
          return <ToastProvider><TaskSheet task={current} status={getListTaskStatus(current, TODAY, 'UTC')} todayKey={TODAY} onClose={onClose} onChanged={(next) => { setCurrent(next); onChanged(next); }} onDeleted={() => {}} /></ToastProvider>;
        }
        render(<Live />);
        typeItem('  Pack charger ');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(addTaskItem).toHaveBeenCalledWith('a', 'Pack charger');
        expect(screen.getByRole('button', { name: /Saving…/ })).toBeDisabled();
        await settle();
        expect(onClose).not.toHaveBeenCalled();
        await act(async () => pending.resolve(savedItem('Pack charger')));
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ items: [expect.objectContaining({ id: 'i1', name: 'Pack charger' })] }));
        expect(updateTask).not.toHaveBeenCalled();
      });

      it('Escape adds it too', async () => {
        vi.mocked(addTaskItem).mockResolvedValueOnce(savedItem('Pack charger') as never);
        const { onClose } = open();
        typeItem('Pack charger');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(addTaskItem).toHaveBeenCalledWith('a', 'Pack charger');
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      });

      it('if adding it fails, the sheet stays open with the text, Retry, and a way to leave anyway', async () => {
        vi.mocked(addTaskItem).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
        const { onClose } = open();
        typeItem('Pack charger');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('That item didn’t save. Your text is back in the box.');
        expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveValue('Pack charger');
        expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('at the 50-item cap it is not dropped: the sheet stays open with the cap message', async () => {
        const items = Array.from({ length: 50 }, (_, index) => ({ id: `i${index}`, user_id: 'user', task_id: 'a', name: `Item ${index}`, is_done: false, position: index, created_at: '', updated_at: '' }));
        const { onClose } = open(task({ items }));
        typeItem('One too many');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        await settle();
        expect(addTaskItem).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('A task can have up to 50 items.');
        expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveValue('One too many');
      });

      it('blank text is ignored and the sheet closes straight away', () => {
        const { onClose } = open();
        typeItem('   ');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(addTaskItem).not.toHaveBeenCalled();
      });
    });

    describe('checklist changes still being saved', () => {
      const items = [{ id: 'i1', user_id: 'user', task_id: 'a', name: 'Passport', is_done: false, position: 0, created_at: '', updated_at: '' }];
      const offline = { data: null, error: { message: 'offline' } };
      // The parent feeds each change back in, as the Tasks page does.
      function openLive() {
        const onClose = vi.fn();
        function Live() {
          const [current, setCurrent] = useState(task({ items }));
          return <ToastProvider><TaskSheet task={current} status={getListTaskStatus(current, TODAY, 'UTC')} todayKey={TODAY} onClose={onClose} onChanged={setCurrent} onDeleted={() => {}} /></ToastProvider>;
        }
        render(<Live />);
        return onClose;
      }
      const done = () => fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      const enterItem = () => {
        const box = screen.getByRole('textbox', { name: 'Add an item' });
        fireEvent.change(box, { target: { value: 'Socks' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        return box;
      };
      const renameItem = () => {
        const field = screen.getByRole('textbox', { name: 'Item: Passport' });
        fireEvent.change(field, { target: { value: 'Passport and visa' } });
        fireEvent.blur(field);
      };

      it('Enter then Done waits for the add, and a failed add keeps the sheet open with the text', async () => {
        const pending = deferred();
        vi.mocked(addTaskItem).mockImplementationOnce((() => pending.promise) as never);
        const onClose = openLive();
        const box = enterItem();
        done();
        await settle();
        expect(onClose).not.toHaveBeenCalled();
        await act(async () => pending.resolve(offline));
        expect(onClose).not.toHaveBeenCalled();
        expect(box).toHaveValue('Socks');
        expect(addTaskItem).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('Enter then Done closes once the add saved, without adding it twice', async () => {
        const pending = deferred();
        vi.mocked(addTaskItem).mockImplementationOnce((() => pending.promise) as never);
        const onClose = openLive();
        enterItem();
        done();
        await act(async () => pending.resolve({ data: { ...items[0], id: 'i2', name: 'Socks', position: 1 }, error: null }));
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(addTaskItem).toHaveBeenCalledTimes(1);
      });

      it('an item typed while the sheet is saving is added too before it closes', async () => {
        const pending = deferred();
        vi.mocked(addTaskItem).mockImplementationOnce((() => pending.promise) as never);
        const onClose = openLive();
        const box = enterItem();
        done();
        fireEvent.change(box, { target: { value: 'Charger' } });
        vi.mocked(addTaskItem).mockResolvedValueOnce({ data: { ...items[0], id: 'i3', name: 'Charger', position: 2 }, error: null } as never);
        await act(async () => pending.resolve({ data: { ...items[0], id: 'i2', name: 'Socks', position: 1 }, error: null }));
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(vi.mocked(addTaskItem).mock.calls).toEqual([['a', 'Socks'], ['a', 'Charger']]);
      });

      it('Done sends a failed rename again and stays open with the text while it keeps failing', async () => {
        vi.mocked(updateTaskItem).mockResolvedValue(offline as never);
        const onClose = openLive();
        renameItem();
        await screen.findByText(/Couldn’t rename “Passport”/);
        done();
        await settle();
        expect(updateTaskItem).toHaveBeenCalledTimes(2);
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Item: Passport' })).toHaveValue('Passport and visa');
        expect(leaveStatus()).toHaveTextContent('Closing now loses the unsaved change.');
        vi.mocked(updateTaskItem).mockResolvedValue({ data: { ...items[0], name: 'Passport and visa' }, error: null } as never);
        done();
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(updateTaskItem).toHaveBeenLastCalledWith('i1', { name: 'Passport and visa' });
      });

      it('a rename that never answers offers the way out', async () => {
        vi.useFakeTimers();
        try {
          vi.mocked(updateTaskItem).mockImplementationOnce((() => new Promise(() => {})) as never);
          const onClose = openLive();
          renameItem();
          done();
          await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
          expect(onClose).not.toHaveBeenCalled();
          fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
          expect(onClose).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      });
    });

    it('an emptied name closes without saving (the saved name stays)', async () => {
      const { onClose } = open();
      fireEvent.change(screen.getByLabelText('Task name'), { target: { value: '  ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updateTask).not.toHaveBeenCalled();
    });
  });

  describe('saving as you go', () => {
    it('after a failed field, typing elsewhere does not send the failed change again', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      open();
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));
      await screen.findByRole('alert');
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'a' } });
      fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Alph' } });
      await settle();
      expect(updateTask).toHaveBeenCalledTimes(1);
    });

    it('a later change sends only its own field, not one that failed earlier', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      open();
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));
      await screen.findByRole('alert');
      fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-11-20' } });
      await settle();
      expect(updateTask).toHaveBeenLastCalledWith('a', { due_date: '2026-11-20' });
    });

    it('the failure stays shown while that field is still unsaved, even after another field saves', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      open();
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));
      await screen.findByRole('alert');
      fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-11-20' } });
      await settle();
      expect(screen.getByRole('alert')).toHaveTextContent('That change didn’t save.');
      fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
      await settle();
      expect(updateTask).toHaveBeenLastCalledWith('a', { priority: 'high' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('a failed field that was put back is no longer failed: a later edit there does not raise the alert', async () => {
      vi.mocked(updateTask).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
      open();
      const name = screen.getByLabelText('Task name');
      fireEvent.change(name, { target: { value: 'Alpha two' } });
      fireEvent.blur(name);
      await screen.findByRole('alert');
      fireEvent.change(name, { target: { value: 'Alpha' } });
      fireEvent.blur(name);
      await settle();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.change(name, { target: { value: 'Alpha three' } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(updateTask).toHaveBeenCalledTimes(1);
    });

    it('overlapping saves of one field cannot leave an older answer on top', async () => {
      const calls: Deferred[] = [];
      vi.mocked(updateTask).mockImplementation(((_id: string, patch: object) => { const next = deferred(); calls.push(next); return next.promise.then(() => ({ data: { ...task(), ...patch }, error: null })); }) as never);
      const { onChanged } = open();
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Low' }));
      // Answer the newest request first, as a slow network can.
      for (let guard = 0; guard < 10; guard++) {
        const open = calls.filter((call) => !call.done);
        if (open.length === 0) break;
        await act(async () => { open.reverse().forEach((call) => call.resolve(null)); });
      }
      expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ priority: 'low' }));
      expect(screen.getByRole('radio', { name: 'Low' })).toBeChecked();
    });

    it('two quick tag edits end with the newest tags in the list', async () => {
      const calls: Deferred[] = [];
      vi.mocked(updateTask).mockImplementation(((_id: string, patch: object) => { const next = deferred(); calls.push(next); return next.promise.then(() => ({ data: { ...task(), ...patch }, error: null })); }) as never);
      const { onChanged } = open(task({ tags: ['home'] }));
      const input = screen.getByLabelText('Add tag');
      fireEvent.change(input, { target: { value: 'work' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.click(screen.getByRole('button', { name: 'Remove tag home' }));
      for (let guard = 0; guard < 10; guard++) {
        const open = calls.filter((call) => !call.done);
        if (open.length === 0) break;
        await act(async () => { open.reverse().forEach((call) => call.resolve(null)); });
      }
      expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ tags: ['work'] }));
    });
  });

  describe('inside the sheet', () => {
    function Live({ initial, onChanged }: { initial: ListTask; onChanged: (task: ListTask) => void }) {
      const [current, setCurrent] = useState(initial);
      return <ToastProvider><TaskSheet task={current} status={getListTaskStatus(current, TODAY, 'UTC')} todayKey={TODAY} onClose={() => {}} onChanged={(next) => { setCurrent(next); onChanged(next); }} onDeleted={() => {}} /></ToastProvider>;
    }

    it('adding a checklist item reports the task with the item', async () => {
      vi.mocked(addTaskItem).mockResolvedValue({ data: { id: 'i1', user_id: 'user', task_id: 'a', name: 'Socks', is_done: false, position: 0, created_at: '', updated_at: '' }, error: null } as never);
      const onChanged = vi.fn();
      render(<Live initial={task()} onChanged={onChanged} />);
      const box = screen.getByRole('textbox', { name: 'Add an item' });
      fireEvent.change(box, { target: { value: 'Socks' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(addTaskItem).toHaveBeenCalledWith('a', 'Socks');
      await settle();
      expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ items: [expect.objectContaining({ id: 'i1', name: 'Socks' })] }));
      expect(screen.getByRole('textbox', { name: 'Item: Socks' })).toBeInTheDocument();
    });

    it('scheduling from the sheet reports the task on its day and shows the day', async () => {
      const created = dayTask({ task_date: TODAY });
      vi.mocked(scheduleTask).mockResolvedValue({ data: created, error: null } as never);
      const onChanged = vi.fn();
      render(<Live initial={task()} onChanged={onChanged} />);
      fireEvent.click(screen.getByRole('button', { name: 'Add to a day' }));
      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
      expect(scheduleTask).toHaveBeenCalledWith('a', { taskDate: TODAY, type: 'yes_no' });
      await waitFor(() => expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ dayTask: created })));
      expect(screen.getByRole('button', { name: 'Remove from day' })).toBeInTheDocument();
    });

    it('removing a done task from its day keeps it done: the completion moves onto the task', async () => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: { id: 'a' }, error: null } as never);
      const onChanged = vi.fn();
      render(<Live initial={task({ dayTask: dayTask({ task_date: TODAY, completed_at: '2026-11-17T08:00:00Z' }) })} onChanged={onChanged} />);
      fireEvent.click(screen.getByRole('button', { name: 'Remove from day' }));
      // A done day task asks first.
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove from day?' })).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ dayTask: null, completed_at: '2026-11-17T08:00:00Z' })));
    });

    it('removing an open task from its day leaves it open', async () => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: { id: 'a' }, error: null } as never);
      const onChanged = vi.fn();
      render(<Live initial={task({ dayTask: dayTask() })} onChanged={onChanged} />);
      fireEvent.click(screen.getByRole('button', { name: 'Remove from day' }));
      await waitFor(() => expect(onChanged).toHaveBeenLastCalledWith(expect.objectContaining({ dayTask: null, completed_at: null })));
    });
  });

  describe('delete', () => {
    it('asks first, then deletes and reports the id', async () => {
      vi.mocked(deleteTask).mockResolvedValue({ error: null } as never);
      const { onDeleted } = open();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      const confirm = screen.getByRole('dialog', { name: 'Delete this task?' });
      expect(confirm).toHaveTextContent('“Alpha” will be removed from Tasks.');
      expect(confirm).not.toHaveTextContent(/day/i);
      expect(deleteTask).not.toHaveBeenCalled();
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('a'));
      expect(deleteTask).toHaveBeenCalledWith('a');
    });

    it('says the scheduled day task goes too when the task is on a day', () => {
      open(task({ dayTask: dayTask() }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      const confirm = screen.getByRole('dialog', { name: 'Delete this task?' });
      expect(confirm).toHaveTextContent(/It is scheduled for Thu,? 19 Nov, so it will be removed from that day too\./);
    });

    it('Cancel keeps the task', () => {
      open();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this task?' })).getByRole('button', { name: 'Cancel' }));
      expect(deleteTask).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Task: Alpha' })).toBeInTheDocument();
    });

    it('a failed delete keeps the sheet open and says so', async () => {
      vi.mocked(deleteTask).mockResolvedValue({ error: { message: 'offline' } } as never);
      const { onDeleted } = open();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this task?' })).getByRole('button', { name: 'Delete' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t delete this task. Try again.');
      expect(onDeleted).not.toHaveBeenCalled();
    });
  });

  describe('accessibility', () => {
    const sheetLive = () => screen.getByTestId('task-sheet-status');
    const item = (id: string, name: string, position: number) => ({ id, user_id: 'user', task_id: 'a', name, is_done: false, position, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z' });

    it('names the dialog after the task while the visible heading stays short', () => {
      open(task({ name: 'Renew passport' }));
      const dialog = screen.getByRole('dialog', { name: 'Task: Renew passport' });
      expect(within(dialog).getByRole('heading', { name: 'Task' })).toBeInTheDocument();
    });

    it('offers no Move up / Move down without a position', () => {
      open();
      expect(screen.queryByRole('button', { name: 'Move up' })).not.toBeInTheDocument();
    });

    it('Move up / Move down report the step and announce the new position; the ends and a locked list do nothing', () => {
      const onMove = vi.fn();
      const handlers = { onClose: vi.fn(), onChanged: vi.fn(), onDeleted: vi.fn() };
      const props = { task: task(), status: getListTaskStatus(task(), TODAY, 'UTC'), todayKey: TODAY, timeZone: 'UTC', onMove, ...handlers };
      const { rerender } = render(<ToastProvider><TaskSheet {...props} position={{ index: 0, count: 3, locked: false }} /></ToastProvider>);
      expect(screen.getByText('Position 1 of 3')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
      expect(onMove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
      expect(onMove).toHaveBeenCalledWith(1);
      expect(sheetLive()).toHaveTextContent('Alpha moved to position 2 of 3');
      rerender(<ToastProvider><TaskSheet {...props} position={{ index: 1, count: 3, locked: true }} /></ToastProvider>);
      expect(screen.getByRole('button', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
      expect(onMove).toHaveBeenCalledTimes(1);
    });

    it('a checklist Move up / Move down is announced in the sheet', () => {
      open(task({ items: [item('1', 'Passport', 0), item('2', 'Socks', 1)] }));
      fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move Socks up' }));
      expect(sheetLive()).toHaveTextContent('Socks moved to position 1 of 2');
    });
  });
});
