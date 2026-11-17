import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleSection } from '@/components/tasks/ScheduleSection';
import { rescheduleTask, scheduleTask, unscheduleTask } from '@/actions/tasks';
import { getListTaskStatus, type ListTask } from '@/lib/tasks/list';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import type { DayTask } from '@/types/database';

vi.mock('@/actions/tasks', () => ({ scheduleTask: vi.fn(), rescheduleTask: vi.fn(), unscheduleTask: vi.fn() }));

const TODAY = '2026-11-17';
const task = (overrides: Partial<ListTask> = {}): ListTask => ({ id: 'a', user_id: 'user', name: 'Alpha', effort: null, rank: 1, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', items: [], dayTask: null, ...overrides });
const dayTask = (overrides: Partial<DayTask> = {}): DayTask => ({ id: 'day-a', user_id: 'user', name: 'Alpha', task_date: '2026-11-19', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 'a', created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });

function show(value: ListTask = task()) {
  const onChange = vi.fn();
  render(<ScheduleSection task={value} status={getListTaskStatus(value, TODAY, 'UTC')} todayKey={TODAY} onChange={onChange} />);
  return onChange;
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('ScheduleSection', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('a task that is not on a day', () => {
    it('schedules a Yes / No task for today by default', async () => {
      const created = dayTask({ task_date: TODAY });
      vi.mocked(scheduleTask).mockResolvedValue({ data: created, error: null } as never);
      const onChange = show();
      fireEvent.click(button('Add to a day'));
      expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
      expect(screen.getByRole('radio', { name: 'Yes / No' })).toBeChecked();
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).toHaveBeenCalledWith('a', { taskDate: TODAY, type: 'yes_no' });
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(created));
    });

    it('a date chip picks the day', async () => {
      const created = dayTask({ task_date: '2026-11-18' });
      vi.mocked(scheduleTask).mockResolvedValue({ data: created, error: null } as never);
      const onChange = show();
      fireEvent.click(button('Add to a day'));
      fireEvent.click(button('Tomorrow'));
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).toHaveBeenCalledWith('a', { taskDate: '2026-11-18', type: 'yes_no' });
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(created));
    });

    it('Tracked without a target blocks submit and says why', () => {
      show();
      fireEvent.click(button('Add to a day'));
      fireEvent.click(screen.getByRole('radio', { name: 'Tracked' }));
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a target above 0.');
      expect(screen.getByLabelText('Target')).toHaveAttribute('aria-invalid', 'true');
    });

    it('Tracked sends the target and unit', async () => {
      const created = dayTask({ type: 'track' });
      vi.mocked(scheduleTask).mockResolvedValue({ data: created, error: null } as never);
      const onChange = show();
      fireEvent.click(button('Add to a day'));
      fireEvent.click(screen.getByRole('radio', { name: 'Tracked' }));
      fireEvent.change(screen.getByLabelText('Target'), { target: { value: '10' } });
      fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'pages' } });
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).toHaveBeenCalledWith('a', { taskDate: TODAY, type: 'track', targetValue: 10, targetUnit: 'pages' });
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(created));
    });

    it('Timed sends only the date and type', async () => {
      const created = dayTask({ type: 'time' });
      vi.mocked(scheduleTask).mockResolvedValue({ data: created, error: null } as never);
      const onChange = show();
      fireEvent.click(button('Add to a day'));
      fireEvent.click(screen.getByRole('radio', { name: 'Timed' }));
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).toHaveBeenCalledWith('a', { taskDate: TODAY, type: 'time' });
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(created));
    });

    it('an empty date blocks submit', () => {
      show();
      fireEvent.click(button('Add to a day'));
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
      fireEvent.click(button('Schedule'));
      expect(scheduleTask).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Choose a date.');
    });

    it('a server error is shown and the form stays', async () => {
      vi.mocked(scheduleTask).mockResolvedValue({ data: null, error: { message: 'Task already scheduled' } } as never);
      const onChange = show();
      fireEvent.click(button('Add to a day'));
      fireEvent.click(button('Schedule'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t schedule it: Task already scheduled');
      expect(onChange).not.toHaveBeenCalled();
      expect(button('Schedule')).toBeEnabled();
    });

    it('a done task cannot be scheduled', () => {
      show(task({ completed_at: '2026-11-16T09:00:00Z' }));
      expect(screen.queryByRole('button', { name: 'Add to a day' })).not.toBeInTheDocument();
      expect(screen.getByText('This task is done. Un-tick it to add it to a day.')).toBeVisible();
    });
  });

  describe('a task that is on a day', () => {
    it('shows the day', () => {
      show(task({ dayTask: dayTask() }));
      expect(screen.getByText(/Thu,? 19 Nov/)).toBeVisible();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('Remove from day calls unscheduleTask and reports no day task', async () => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: { id: 'a' }, error: null } as never);
      const onChange = show(task({ dayTask: dayTask() }));
      fireEvent.click(button('Remove from day'));
      expect(unscheduleTask).toHaveBeenCalledWith('a');
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    });

    it('Change day moves it with rescheduleTask', async () => {
      vi.mocked(rescheduleTask).mockResolvedValue({ data: dayTask({ task_date: '2026-11-21' }), error: null } as never);
      const onChange = show(task({ dayTask: dayTask({ current_value: 2 }) }));
      fireEvent.click(button('Change day'));
      expect(screen.getByLabelText('Date')).toHaveValue('2026-11-19');
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-21' } });
      fireEvent.click(button('Move'));
      expect(rescheduleTask).toHaveBeenCalledWith('a', '2026-11-21');
      // Only the date moves: the progress already loaded for the day task is kept.
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'day-a', task_date: '2026-11-21', current_value: 2 })));
    });

    it('a tracked task shows its progress and links to its day', () => {
      show(task({ dayTask: dayTask({ type: 'track', task_date: TODAY, current_value: 3, target_value: 10, target_unit: 'pages' }) }));
      expect(screen.getByText('3 / 10 pages')).toBeVisible();
      expect(screen.getByRole('link', { name: 'Open it on its day' })).toHaveAttribute('href', `/day/${TODAY}`);
    });

    it('a done task keeps Remove from day but does not offer Change day', () => {
      show(task({ dayTask: dayTask({ task_date: TODAY, completed_at: '2026-11-17T08:00:00Z' }) }));
      expect(screen.queryByRole('button', { name: 'Change day' })).not.toBeInTheDocument();
      expect(button('Remove from day')).toBeEnabled();
      expect(screen.getByText('Removing it from the day keeps this task done.')).toBeVisible();
    });

    it.each([
      ['a tracked task with progress', dayTask({ type: 'track', target_value: 10, target_unit: 'pages', current_value: 3 })],
      ['a timed task with a time', dayTask({ type: 'time', completed_time: '07:30:00' })],
      ['a done task', dayTask({ task_date: TODAY, completed_at: '2026-11-17T08:00:00Z' })],
    ])('%s asks before removing it from the day', async (_label, linked) => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: { id: 'a' }, error: null } as never);
      const onChange = show(task({ dayTask: linked }));
      fireEvent.click(button('Remove from day'));
      expect(unscheduleTask).not.toHaveBeenCalled();
      const dialog = await screen.findByRole('dialog', { name: 'Remove from day?' });
      const date = formatCalendarDateKey(linked.task_date, { weekday: 'short', day: 'numeric', month: 'short' });
      expect(dialog).toHaveTextContent(`Its progress on ${date} will be lost. The task stays in your list.`);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
      expect(unscheduleTask).toHaveBeenCalledWith('a');
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    });

    it('cancelling the confirm keeps it on its day', async () => {
      const onChange = show(task({ dayTask: dayTask({ type: 'track', target_value: 10, current_value: 1 }) }));
      fireEvent.click(button('Remove from day'));
      const dialog = await screen.findByRole('dialog', { name: 'Remove from day?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(unscheduleTask).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('a tracked task with no progress yet is removed without asking', async () => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: { id: 'a' }, error: null } as never);
      const onChange = show(task({ dayTask: dayTask({ type: 'track', target_value: 10, current_value: 0 }) }));
      fireEvent.click(button('Remove from day'));
      expect(unscheduleTask).toHaveBeenCalledWith('a');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    });

    it('a failed removal is reported', async () => {
      vi.mocked(unscheduleTask).mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
      const onChange = show(task({ dayTask: dayTask() }));
      fireEvent.click(button('Remove from day'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t remove it from the day: offline');
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
