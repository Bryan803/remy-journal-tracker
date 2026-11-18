import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskList } from '@/components/tasks';
import type { ListTask } from '@/lib/tasks/list';
import { mockRowLayout, press } from './dnd-test-utils';

const TODAY = '2026-11-17';
const task = (id: string, name: string, rank: number): ListTask => ({ id, user_id: 'user', name, effort: null, rank, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal', note: null, completed_at: null, created_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', items: [], dayTask: null });
const TASKS = [task('a', 'Alpha', 0), task('b', 'Beta', 1), task('c', 'Gamma', 2)];

const base = { label: 'Open tasks', todayKey: TODAY, timeZone: 'UTC', onToggle: () => {}, onOpen: () => {} };
const handle = (name: string) => screen.getByRole('button', { name: `Reorder ${name}` });
const handles = () => screen.queryAllByRole('button', { name: /^Reorder / });
const names = () => within(screen.getByRole('list', { name: 'Open tasks' })).getAllByRole('listitem').map((li) => li.querySelector('[data-task-name]')?.textContent);

describe('TaskList reordering', () => {
  beforeEach(() => { mockRowLayout(); });
  afterEach(() => vi.restoreAllMocks());

  it('has no reorder handles unless a reorder callback is given', () => {
    render(<TaskList {...base} tasks={TASKS} />);
    expect(handles()).toHaveLength(0);
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('gives every row a handle button labelled with its task name', () => {
    render(<TaskList {...base} tasks={TASKS} onReorder={() => {}} />);
    expect(handles().map((button) => button.getAttribute('aria-label'))).toEqual(['Reorder Alpha', 'Reorder Beta', 'Reorder Gamma']);
    expect(handle('Alpha').tagName).toBe('BUTTON');
  });

  it('the handle is a 44px target that keeps the browser from scrolling when dragged', () => {
    render(<TaskList {...base} tasks={TASKS} onReorder={() => {}} />);
    expect(handle('Alpha')).toHaveClass('h-11', 'w-11', 'touch-none');
  });

  it('Space, ArrowDown, Space moves a row down one place and reports the new id order', async () => {
    const onReorder = vi.fn();
    render(<TaskList {...base} tasks={TASKS} onReorder={onReorder} />);
    handle('Alpha').focus();
    await press(handle('Alpha'), 'Space');
    await press(document.body, 'ArrowDown');
    await press(document.body, 'Space');
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'c']);
  });

  it('Escape cancels a keyboard move without reordering', async () => {
    const onReorder = vi.fn();
    render(<TaskList {...base} tasks={TASKS} onReorder={onReorder} />);
    await press(handle('Alpha'), 'Space');
    await press(document.body, 'ArrowDown');
    await press(document.body, 'Escape');
    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Reordering cancelled. Alpha is back at position 1 of 3.');
  });

  it('announces moves to screen readers by task name and position', async () => {
    render(<TaskList {...base} tasks={TASKS} onReorder={() => {}} />);
    const live = screen.getByRole('status');
    await press(handle('Alpha'), 'Space');
    expect(live).toHaveTextContent('Picked up Alpha. Position 1 of 3.');
    await press(document.body, 'ArrowDown');
    expect(live).toHaveTextContent('Alpha moved to position 2 of 3.');
    await press(document.body, 'Space');
    expect(live).toHaveTextContent('Alpha dropped at position 2 of 3.');
  });

  it('tells keyboard users how to reorder', () => {
    render(<TaskList {...base} tasks={TASKS} onReorder={() => {}} />);
    const describedBy = handle('Alpha').getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent('Press Space to pick up a task, use the arrow keys to move it, press Space again to drop it, or press Escape to cancel.');
  });

  it('rows still being saved get no handle', () => {
    render(<TaskList {...base} tasks={TASKS} pendingIds={new Set(['a'])} onReorder={() => {}} />);
    expect(handles().map((button) => button.getAttribute('aria-label'))).toEqual(['Reorder Beta', 'Reorder Gamma']);
  });

  it('when reordering is locked the handles stay but do not start a move', async () => {
    const onReorder = vi.fn();
    render(<TaskList {...base} tasks={TASKS} reorderLocked onReorder={onReorder} />);
    expect(handle('Alpha')).toHaveAttribute('aria-disabled', 'true');
    await press(handle('Alpha'), 'Space');
    await press(document.body, 'ArrowDown');
    await press(document.body, 'Space');
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('with a filter active the handles are hidden and a hint says how to get them back', () => {
    render(<TaskList {...base} tasks={TASKS} filterActive onReorder={() => {}} />);
    expect(handles()).toHaveLength(0);
    expect(screen.getByText('Clear the filter to reorder')).toBeVisible();
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('shows no filter hint on a list that cannot be reordered anyway', () => {
    render(<TaskList {...base} tasks={TASKS} filterActive />);
    expect(screen.queryByText('Clear the filter to reorder')).not.toBeInTheDocument();
  });
});
