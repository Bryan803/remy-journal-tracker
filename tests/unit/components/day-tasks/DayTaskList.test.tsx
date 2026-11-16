import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DayTaskList } from '@/components/day-tasks';
import { completeDayTaskAtTime, createDayTask, setDayTaskCompleted, updateDayTask, updateDayTaskNote, updateDayTaskProgress } from '@/actions/day-tasks';
import type { DayTask } from '@/types/database';

vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));

describe('DayTaskList', () => {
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
});
