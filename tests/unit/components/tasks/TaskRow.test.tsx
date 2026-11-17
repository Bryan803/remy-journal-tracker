import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TaskRow } from '@/components/tasks/TaskRow';
import { getListTaskStatus, type ListTask } from '@/lib/tasks/list';
import type { DayTask, TaskItem } from '@/types/database';

const TODAY = '2026-11-17';
const TZ = 'UTC';

const task = (overrides: Partial<ListTask> = {}): ListTask => ({ id: 't1', user_id: 'user', name: 'Call the bank', effort: null, rank: 0, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', items: [], dayTask: null, ...overrides });
const dayTask = (overrides: Partial<DayTask> = {}): DayTask => ({ id: 'd1', user_id: 'user', name: 'Call the bank', task_date: TODAY, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 't1', created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...overrides });
const item = (id: string, is_done: boolean): TaskItem => ({ id, user_id: 'user', task_id: 't1', name: id, is_done, position: 0, created_at: '', updated_at: '' });

function renderRow(value: ListTask, extra: Partial<React.ComponentProps<typeof TaskRow>> = {}) {
  const onToggle = vi.fn(); const onOpen = vi.fn();
  render(<ul><TaskRow task={value} status={getListTaskStatus(value, TODAY, TZ)} todayKey={TODAY} onToggle={onToggle} onOpen={onOpen} {...extra} /></ul>);
  return { onToggle, onOpen };
}

describe('TaskRow', () => {
  it('plain open task: a tick box that completes it (its label carries the state, no aria-pressed), and a body button that opens it', () => {
    const { onToggle, onOpen } = renderRow(task());
    const tick = screen.getByRole('button', { name: 'Mark Call the bank complete' });
    expect(tick).not.toHaveAttribute('aria-pressed');
    fireEvent.click(tick);
    expect(onToggle).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: /^Call the bank/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('plain done task: a tick box that un-ticks it (label only, no aria-pressed)', () => {
    const { onToggle } = renderRow(task({ completed_at: '2026-11-16T09:00:00Z' }));
    const tick = screen.getByRole('button', { name: 'Mark Call the bank incomplete' });
    expect(tick).not.toHaveAttribute('aria-pressed');
    fireEvent.click(tick);
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('linked yes/no task scheduled today: tick box plus a Today chip', () => {
    const { onToggle } = renderRow(task({ dayTask: dayTask() }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Call the bank complete' }));
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(screen.getByText('Today')).toBeVisible();
  });

  it('linked yes/no task on a future day shows a short date chip', () => {
    renderRow(task({ dayTask: dayTask({ task_date: '2026-11-19' }) }));
    expect(screen.getByText('Thu 19 Nov')).toBeVisible();
    expect(screen.queryByText('Today')).not.toBeInTheDocument();
  });

  it('linked task whose day has passed and is still open is marked as carried over', () => {
    renderRow(task({ dayTask: dayTask({ task_date: '2026-11-12' }) }));
    expect(screen.getByText(/Carried over/)).toBeVisible();
  });

  it('linked typed task: no tick box; a control showing progress that links to its day', () => {
    const { onToggle } = renderRow(task({ name: 'Read chapter', dayTask: dayTask({ type: 'track', task_date: '2026-11-19', current_value: 3, target_value: 10, target_unit: 'pages' }) }));
    expect(screen.queryByRole('button', { name: /^Mark / })).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Read chapter.*3 \/ 10 pages/ });
    expect(link).toHaveAttribute('href', '/day/2026-11-19');
    expect(screen.getByText('3 / 10 pages')).toBeVisible();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('shows metadata in order: priority, due date, late badge, items, note, tags, scheduled chip', () => {
    renderRow(task({ priority: 'high', due_date: '2026-11-13', items: [item('a', true), item('b', true), item('c', false), item('d', false), item('e', false)], note: 'Bring ID', tags: ['work', 'home'], dayTask: dayTask() }));
    const meta = screen.getByTestId('task-row-meta');
    expect(meta.textContent).toMatch(/High.*Fri 13 Nov.*Late 4d.*2\/5.*Has a note.*#work.*#home.*Today/);
  });

  it('shows no metadata line for a bare task, and nothing for normal priority', () => {
    renderRow(task());
    expect(screen.queryByTestId('task-row-meta')).not.toBeInTheDocument();
    expect(screen.queryByText(/Normal/)).not.toBeInTheDocument();
  });

  it('a due date that is not overdue shows no late badge; a done task never shows one', () => {
    renderRow(task({ due_date: '2026-11-20' }));
    expect(screen.getByText('Fri 20 Nov')).toBeVisible();
    expect(screen.queryByText(/^Late/)).not.toBeInTheDocument();
  });

  it('a done overdue task shows no late badge', () => {
    renderRow(task({ due_date: '2026-11-13', completed_at: '2026-11-16T09:00:00Z' }));
    expect(screen.queryByText(/^Late/)).not.toBeInTheDocument();
  });

  it('break days do not count toward the late badge', () => {
    renderRow(task({ due_date: '2026-11-13' }), { breakDays: new Set(['2026-11-14', '2026-11-15']) });
    expect(screen.getByText('Late 2d')).toBeInTheDocument();
  });

  it('long names wrap up to three lines instead of truncating', () => {
    const name = 'Sort the whole garage including the boxes from the move and the paint tins '.repeat(3).trim();
    renderRow(task({ name }));
    const label = screen.getByText(name);
    expect(label.className).toMatch(/(^|\s)line-clamp-3(\s|$)/);
    expect(label.className).toMatch(/(^|\s)break-words(\s|$)/);
    expect(label.className).not.toMatch(/(^|\s)truncate(\s|$)/);
  });

  it('renders a supplied drag handle', () => {
    renderRow(task(), { dragHandle: <button type="button">Reorder</button> });
    expect(screen.getByRole('button', { name: 'Reorder' })).toBeInTheDocument();
  });

  it('a row still being saved cannot be ticked or opened', () => {
    const { onToggle, onOpen } = renderRow(task(), { pending: true });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Call the bank complete' }));
    fireEvent.click(screen.getByRole('button', { name: /^Call the bank/ }));
    expect(onToggle).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
