import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DayTaskList } from '@/components/day-tasks';
import { completeDayTaskAtTime, createDayTask, setDayTaskCompleted, deleteDayTask, updateDayTask, updateDayTaskNote, updateDayTaskProgress } from '@/actions/day-tasks';
import type { DayTask } from '@/types/database';

vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));

describe('DayTaskList', () => {
  it('keeps a day rename and says so when the Tasks list rename failed', async () => {
    const linked: DayTask = { id: 'linked-1', user_id: 'user-1', name: 'Write report', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 'task-1', created_at: '', updated_at: '' };
    vi.mocked(updateDayTask).mockResolvedValue({ data: { ...linked, name: 'Write the report' }, error: new Error('Renamed on this day, but not in your Tasks list. Try again.') } as never);
    render(<DayTaskList initialTasks={[linked]} date="2026-08-02" />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Write report' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Write the report' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByText('Renamed on this day, but not in your Tasks list. Try again.')).toBeInTheDocument();
    expect(screen.getByText('Write the report')).toBeInTheDocument();
  });

  it('creates a date-specific tracking task', async () => {
    vi.mocked(createDayTask).mockResolvedValue({ data: { id: 'task-1', user_id: 'user-1', name: 'Pack lunch', task_date: '2026-08-02', type: 'track', target_value: 1, target_unit: 'times', current_value: 0, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    render(<DayTaskList initialTasks={[]} date="2026-08-02" />);
    fireEvent.click(screen.getByText('Nothing extra planned for this day. Add a one-off yes/no, time, or tracking task.'));
    const dialog = screen.getByRole('dialog', { name: 'Add a day task' });
    fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Pack lunch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createDayTask).toHaveBeenCalledWith({ name: 'Pack lunch', taskDate: '2026-08-02', type: 'track', targetValue: 1, targetUnit: 'times' }));
    expect(await screen.findByText('Pack lunch')).toBeInTheDocument();
  });

  it('creates a clock-time task without a tracking target and records its time', async () => {
    vi.mocked(createDayTask).mockResolvedValue({ data: { id: 'wake-1', user_id: 'user-1', name: 'Wake up', task_date: '2026-08-02', type: 'time', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    vi.mocked(completeDayTaskAtTime).mockResolvedValue({ data: { id: 'wake-1', user_id: 'user-1', name: 'Wake up', task_date: '2026-08-02', type: 'time', target_value: null, target_unit: null, current_value: null, completed_time: '06:30:00', submitted_at: '', completed_at: '', source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    render(<DayTaskList initialTasks={[]} date="2026-08-02" />);
    fireEvent.click(screen.getByText('Nothing extra planned for this day. Add a one-off yes/no, time, or tracking task.'));
    const dialog = screen.getByRole('dialog', { name: 'Add a day task' });
    fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Wake up' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Time entry' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createDayTask).toHaveBeenCalledWith({ name: 'Wake up', taskDate: '2026-08-02', type: 'time' }));
    const timeInput = await screen.findByLabelText('Completed time for Wake up');
    fireEvent.change(timeInput, { target: { value: '06:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save time' }));
    await waitFor(() => expect(completeDayTaskAtTime).toHaveBeenCalledWith('wake-1', '2026-08-02', '06:30'));
    expect(await screen.findByText('Recorded at 06:30')).toBeInTheDocument();
  });

  it('creates and completes a yes/no day task', async () => {
    vi.mocked(createDayTask).mockResolvedValue({ data: { id: 'task-yes-no', user_id: 'user-1', name: 'Call Mum', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    vi.mocked(setDayTaskCompleted).mockResolvedValue({ data: { id: 'task-yes-no', user_id: 'user-1', name: 'Call Mum', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: '2026-08-02T08:00:00Z', completed_at: '2026-08-02T08:00:00Z', source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    render(<DayTaskList initialTasks={[]} date="2026-08-02" />);
    fireEvent.click(screen.getByText('Nothing extra planned for this day. Add a one-off yes/no, time, or tracking task.'));
    const dialog = screen.getByRole('dialog', { name: 'Add a day task' });
    fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Call Mum' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes / No' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createDayTask).toHaveBeenCalledWith({ name: 'Call Mum', taskDate: '2026-08-02', type: 'yes_no' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Call Mum complete' }));
    await waitFor(() => expect(setDayTaskCompleted).toHaveBeenCalledWith('task-yes-no', '2026-08-02', true));
    expect(await screen.findByRole('button', { name: 'Mark Call Mum incomplete' })).toBeInTheDocument();
  });

  it('replaces task state when the selected date changes', async () => {
    const first = { id: 'first', user_id: 'user-1', name: 'First day task', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' } as const;
    const second = { ...first, id: 'second', name: 'Second day task', task_date: '2026-08-03' };
    const { rerender } = render(<DayTaskList key="2026-08-02" initialTasks={[first]} date="2026-08-02" />);
    expect(screen.getByText('First day task')).toBeInTheDocument();
    rerender(<DayTaskList key="2026-08-03" initialTasks={[second]} date="2026-08-03" />);
    expect(await screen.findByText('Second day task')).toBeInTheDocument();
    expect(screen.queryByText('First day task')).not.toBeInTheDocument();
  });

  it('keeps carryover tracking controls responsive and coalesces rapid taps', async () => {
    const task: DayTask = { id: 'track-fast', user_id: 'user-1', name: 'Clear vent', task_date: '2026-08-01', type: 'track', target_value: 20, target_unit: 'times', current_value: 0, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    let resolveFirst!: (value: { data: typeof task; error: null }) => void;
    vi.mocked(updateDayTaskProgress)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve as typeof resolveFirst; }) as never)
      .mockResolvedValueOnce({ data: { ...task, current_value: 10 }, error: null } as never);
    render(<DayTaskList initialTasks={[task]} date="2026-08-19" heading="From earlier days" showAdd={false} showAssignment />);

    const increase = screen.getByRole('button', { name: 'Increase Clear vent progress' });
    for (let tap = 0; tap < 10; tap += 1) fireEvent.click(increase);

    expect(screen.getByText('10 / 20 times')).toBeVisible();
    expect(increase).toBeEnabled();
    expect(updateDayTaskProgress).toHaveBeenCalledTimes(1);
    resolveFirst({ data: { ...task, current_value: 1 }, error: null });
    await waitFor(() => expect(updateDayTaskProgress).toHaveBeenLastCalledWith('track-fast', '2026-08-19', 10));
    await waitFor(() => expect(updateDayTaskProgress).toHaveBeenCalledTimes(2));
    expect(screen.getByText('10 / 20 times')).toBeVisible();
  });

  it('saves typed and stepped task progress', async () => {
    const task: DayTask = { id: 'track-entry', user_id: 'user-1', name: 'Read pages', task_date: '2026-08-19', type: 'track', target_value: 20, target_unit: 'pages', current_value: 2, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    vi.mocked(updateDayTaskProgress).mockReset().mockImplementation(async (_id, _date, value) => ({ data: { ...task, current_value: value }, error: null } as never));
    render(<DayTaskList initialTasks={[task]} date="2026-08-19" />);
    const current = screen.getByRole('textbox', { name: 'Add to or subtract from Read pages progress; press Enter' });
    fireEvent.change(current, { target: { value: '8' } });
    fireEvent.keyDown(current, { key: 'Enter' });
    await waitFor(() => expect(updateDayTaskProgress).toHaveBeenCalledWith('track-entry', '2026-08-19', 10));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Read pages progress' }));
    await waitFor(() => expect(updateDayTaskProgress).toHaveBeenLastCalledWith('track-entry', '2026-08-19', 11));
  });

  it('restores failed typed task progress and retries the same value', async () => {
    const task: DayTask = { id: 'track-retry', user_id: 'user-1', name: 'Read pages', task_date: '2026-08-19', type: 'track', target_value: 20, target_unit: 'pages', current_value: 2, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    vi.mocked(updateDayTaskProgress).mockReset().mockResolvedValueOnce({ data: null, error: new Error('Offline') } as never).mockResolvedValueOnce({ data: { ...task, current_value: 5 }, error: null } as never);
    render(<DayTaskList initialTasks={[task]} date="2026-08-19" />);
    const current = screen.getByRole('textbox', { name: 'Add to or subtract from Read pages progress; press Enter' });
    fireEvent.change(current, { target: { value: '5' } });
    fireEvent.keyDown(current, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.getByText('2 / 20 pages')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(updateDayTaskProgress).toHaveBeenLastCalledWith('track-retry', '2026-08-19', 7));
  });

  it('keeps future dates planning-only while allowing definition edits with an immutable type', async () => {
    const task: DayTask = { id: 'future', user_id: 'user', name: 'Pack bag', task_date: '2026-08-26', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    vi.mocked(updateDayTask).mockResolvedValue({ data: { ...task, name: 'Pack travel bag' }, error: null } as never);
    render(<DayTaskList initialTasks={[task]} date="2026-08-26" todayKey="2026-08-25" />);
    expect(screen.getByText(/future dates are for planning/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Mark .* complete/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Pack bag' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit day task' });
    expect(within(dialog).getByText(/cannot be changed/i)).toBeVisible();
    fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Pack travel bag' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save task' }));
    await waitFor(() => expect(updateDayTask).toHaveBeenCalledWith('future', { name: 'Pack travel bag', taskDate: '2026-08-26' }));
  });

  it('saves an optional note on the selected task entry', async () => {
    const task: DayTask = { id: 'noted', user_id: 'user', name: 'Call Mum', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    vi.mocked(updateDayTaskNote).mockResolvedValue({ data: { ...task, note: 'Discuss travel' }, error: null } as never);
    render(<DayTaskList initialTasks={[task]} date="2026-08-02" />);
    fireEvent.click(screen.getByRole('button', { name: /✎ Note/ }));
    fireEvent.change(screen.getByLabelText('Note for Call Mum'), { target: { value: 'Discuss travel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(updateDayTaskNote).toHaveBeenCalledWith('noted', '2026-08-02', 'Discuss travel'));
  });

  it('auto-hides the status notice after 3 seconds', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(createDayTask).mockResolvedValue({ data: { id: 'moved', user_id: 'user-1', name: 'Later task', task_date: '2026-08-05', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
      render(<DayTaskList initialTasks={[]} date="2026-08-02" />);
      fireEvent.click(screen.getByText(/Nothing extra planned/));
      const dialog = screen.getByRole('dialog', { name: 'Add a day task' });
      fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Later task' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Yes / No' }));
      await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' })); });
      // The task lands on a different date, so a status notice appears.
      await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Added to/));
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('creates a past-dated task via the Yesterday chip and links to view it', async () => {
    vi.mocked(createDayTask).mockResolvedValue({ data: { id: 'yday', user_id: 'user-1', name: 'Missed task', task_date: '2026-08-01', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }, error: null } as never);
    render(<DayTaskList initialTasks={[]} date="2026-08-02" todayKey="2026-08-02" />);
    fireEvent.click(screen.getByText(/Nothing extra planned/));
    const dialog = screen.getByRole('dialog', { name: 'Add a day task' });
    fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Missed task' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes / No' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yesterday' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(createDayTask).toHaveBeenCalledWith({ name: 'Missed task', taskDate: '2026-08-01', type: 'yes_no' }));
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/Added to/);
    expect(within(status).getByRole('link', { name: 'View' })).toHaveAttribute('href', '/?date=2026-08-01');
  });

  it('carryover Late badges subtract break days', () => {
    const old = { id: 'old', user_id: 'user-1', name: 'Old chore', task_date: '2026-08-10', type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' };
    render(<DayTaskList initialTasks={[old]} date="2026-08-15" todayKey="2026-08-15" showAdd={false} lateAsOf="2026-08-15" breakDays={['2026-08-12', '2026-08-13']} />);
    expect(screen.getByText('Late 3d')).toBeInTheDocument();
  });
  describe('linked Tasks items', () => {
    const base = { id: 'linked-1', user_id: 'user-1', name: 'Book dentist', task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 'list-1', created_at: '', updated_at: '' } as unknown as DayTask;

    it('shows a From Tasks link only for linked day tasks', () => {
      render(<DayTaskList initialTasks={[base, { ...base, id: 'plain', name: 'Plain', source_task_id: null }]} date="2026-08-02" />);
      const links = screen.getAllByRole('link', { name: /^From Tasks/ });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', '/tasks');
    });

    it('keeps the From Tasks link outside the tap-to-complete button on yes/no tasks', () => {
      render(<DayTaskList initialTasks={[{ ...base, type: 'yes_no', target_value: null, target_unit: null, current_value: null }]} date="2026-08-02" />);
      const link = screen.getByRole('link', { name: 'From Tasks: Book dentist' });
      expect(link.closest('button')).toBeNull();
    });

    it('confirms deletion of a linked task with Tasks list copy', async () => {
      vi.mocked(deleteDayTask).mockResolvedValue({ error: null } as never);
      render(<DayTaskList initialTasks={[base]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Book dentist' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      expect(deleteDayTask).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('This removes it from this day. It stays in your Tasks list.')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(deleteDayTask).toHaveBeenCalledWith('linked-1'));
    });

    it('says the task stays as done when the linked day task is complete', () => {
      render(<DayTaskList initialTasks={[{ ...base, completed_at: '2026-08-02T08:00:00Z', submitted_at: '2026-08-02T08:00:00Z' }]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Book dentist' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      expect(within(screen.getByRole('dialog')).getByText('This removes it from this day. It stays in your Tasks list as done.')).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    const yesNo = (id: string, name: string, overrides: Partial<DayTask> = {}) => ({ id, user_id: 'user-1', name, task_date: '2026-08-02', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '', ...overrides }) as unknown as DayTask;

    it('names the From Tasks link after its task, keeping the visible text in the name', () => {
      render(<DayTaskList initialTasks={[yesNo('l', 'Book dentist', { source_task_id: 'list-1' })]} date="2026-08-02" />);
      const link = screen.getByRole('link', { name: 'From Tasks: Book dentist' });
      expect(link).toHaveTextContent('From Tasks');
    });

    it('deleting a task from its menu moves focus to the next task', async () => {
      vi.mocked(deleteDayTask).mockResolvedValue({ error: null } as never);
      render(<DayTaskList initialTasks={[yesNo('a', 'Alpha'), yesNo('b', 'Beta')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Mark Beta complete' })).toHaveFocus();
    });

    it('deleting the last task moves focus to the previous one', async () => {
      vi.mocked(deleteDayTask).mockResolvedValue({ error: null } as never);
      render(<DayTaskList initialTasks={[yesNo('a', 'Alpha'), yesNo('b', 'Beta')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Beta' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      await waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Mark Alpha complete' })).toHaveFocus();
    });

    it('deleting the only task moves focus to the list heading', async () => {
      vi.mocked(deleteDayTask).mockResolvedValue({ error: null } as never);
      render(<DayTaskList initialTasks={[yesNo('a', 'Alpha')]} date="2026-08-02" heading="Day tasks" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
      expect(screen.getByRole('heading', { name: 'Day tasks' })).toHaveFocus();
    });

    it('a linked delete confirmed in the dialog also moves focus to the next task', async () => {
      vi.mocked(deleteDayTask).mockResolvedValue({ error: null } as never);
      render(<DayTaskList initialTasks={[yesNo('a', 'Alpha', { source_task_id: 'list-1' }), yesNo('b', 'Beta')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Mark Beta complete' })).toHaveFocus();
    });
  });

  describe('a lost connection', () => {
    const make = (type: string) => ({ id: 'off', user_id: 'user-1', name: 'Stretch', task_date: '2026-08-02', type, target_value: type === 'track' ? 5 : null, target_unit: type === 'track' ? 'times' : null, current_value: type === 'track' ? 0 : null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' }) as unknown as DayTask;
    const offline = new Error('Failed to fetch');

    it('frees tracking progress and retries it', async () => {
      vi.mocked(updateDayTaskProgress).mockReset().mockRejectedValueOnce(offline).mockResolvedValueOnce({ data: { ...make('track'), current_value: 1 }, error: null } as never);
      render(<DayTaskList initialTasks={[make('track')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Increase Stretch progress' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
      expect(screen.queryByText('Saving task progress')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(screen.getByText('1 / 5 times')).toBeInTheDocument());
      expect(updateDayTaskProgress).toHaveBeenCalledTimes(2);
    });

    it('shows the error on a yes/no tick and lets it be tapped again', async () => {
      vi.mocked(setDayTaskCompleted).mockReset().mockRejectedValueOnce(offline).mockResolvedValueOnce({ data: { ...make('yes_no'), completed_at: 'x' }, error: null } as never);
      render(<DayTaskList initialTasks={[make('yes_no')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Stretch complete' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
      const again = screen.getByRole('button', { name: 'Mark Stretch complete' });
      await waitFor(() => expect(again).toBeEnabled());
      fireEvent.click(again);
      expect(await screen.findByRole('button', { name: 'Mark Stretch incomplete' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows the error for a time entry and a delete', async () => {
      vi.mocked(completeDayTaskAtTime).mockReset().mockRejectedValueOnce(offline);
      vi.mocked(deleteDayTask).mockReset().mockRejectedValueOnce(offline);
      render(<DayTaskList initialTasks={[make('time')]} date="2026-08-02" />);
      fireEvent.change(screen.getByLabelText('Completed time for Stretch'), { target: { value: '06:30' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save time' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save time' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Stretch' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete');
      expect(screen.getByText('Stretch')).toBeInTheDocument();
    });

    it('keeps the add and edit forms open with the error', async () => {
      vi.mocked(createDayTask).mockReset().mockRejectedValueOnce(offline);
      vi.mocked(updateDayTask).mockReset().mockRejectedValueOnce(offline);
      render(<DayTaskList initialTasks={[make('yes_no')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
      let dialog = screen.getByRole('dialog', { name: 'Add a day task' });
      fireEvent.change(within(dialog).getByLabelText('Task name'), { target: { value: 'Walk' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save');
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Add task' })).toBeEnabled());
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Stretch' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
      dialog = screen.getByRole('dialog', { name: 'Edit day task' });
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save task' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save');
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save task' })).toBeEnabled());
    });

    it('says a note could not be saved and keeps the draft', async () => {
      vi.mocked(updateDayTaskNote).mockReset().mockRejectedValueOnce(offline);
      render(<DayTaskList initialTasks={[make('yes_no')]} date="2026-08-02" />);
      fireEvent.click(screen.getByRole('button', { name: /✎ Note/ }));
      fireEvent.change(screen.getByLabelText('Note for Stretch'), { target: { value: 'keep me' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not save note.');
      expect(screen.getByLabelText('Note for Stretch')).toHaveValue('keep me');
    });
  });
});
