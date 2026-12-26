import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setHabitsArchived } from '@/actions/habits';
import { HabitList, type HabitWithCategory } from '@/components/habits/HabitList';
import type { HabitCompletion } from '@/types/database';

vi.mock('@/actions/habits', () => ({ setHabitsArchived: vi.fn(async (ids: string[]) => ({ count: ids.length, error: null })) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const habits: HabitWithCategory[] = [
  { id: 'one', user_id: 'user', category_id: null, categories: null, name: 'Drink water', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '', updated_at: '' },
  { id: 'two', user_id: 'user', category_id: null, categories: null, name: 'Read pages', description: null, type: 'count', target_value: 10, target_unit: 'pages', schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '', updated_at: '' },
];
const completions: HabitCompletion[] = [{ id: 'done', habit_id: 'one', completed_date: '2026-08-02', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' }];

describe('HabitList display views', () => {
  it('shows every habit together by default and filters by completion', () => {
    render(<HabitList habits={habits} completions={completions} />);
    expect(screen.getByText('Drink water')).toBeInTheDocument();
    expect(screen.getByText('Read pages')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Completed' }));
    expect(screen.getByText('Drink water')).toBeInTheDocument();
    expect(screen.queryByText('Read pages')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not complete' }));
    expect(screen.queryByText('Drink water')).not.toBeInTheDocument();
    expect(screen.getByText('Read pages')).toBeInTheDocument();
  });

  it('keeps the selected category in pagination links', () => {
    render(<HabitList habits={habits} completions={completions} page={2} hasNextPage categoryKey="category-1" />);
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/habits?category=category-1');
    expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/habits?category=category-1&page=3');
  });
});

describe('HabitList streak chip', () => {
  it('shows the current streak beside the schedule, only for habits that have one', () => {
    render(<HabitList habits={habits} completions={completions} streaks={{ one: { count: 4, unit: 'day', capped: false } }} />);
    const row = screen.getByText('Drink water').closest('a') as HTMLElement;
    expect(row).toContainElement(screen.getByRole('img', { name: '4-day streak' }));
    expect((screen.getByText('Read pages').closest('a') as HTMLElement).querySelector('[role="img"]')).toBeNull();
  });
});

describe('HabitList archive', () => {
  it('archives the selected habits after a confirmation', async () => {
    render(<HabitList habits={habits} completions={completions} archivedCount={2} />);
    expect(screen.getByRole('link', { name: 'Archived 2' })).toHaveAttribute('href', '/habits?category=archived');
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: /Drink water/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(setHabitsArchived).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Archive 1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toBeInTheDocument());
    expect(setHabitsArchived).toHaveBeenLastCalledWith(['one'], true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('drops selected habits that a filter hides', () => {
    const { rerender } = render(<HabitList habits={habits} completions={completions} archivedCount={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: /Drink water/ }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    rerender(<HabitList habits={[{ ...habits[1], is_active: false }]} completions={[]} categoryKey="archived" archivedCount={1} />);
    expect(screen.getByText('0 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeDisabled();
  });

  it('restores the selected habits from the Archived view and keeps them selected when that fails', async () => {
    render(<HabitList habits={habits.map((habit) => ({ ...habit, is_active: false }))} completions={completions} categoryKey="archived" archivedCount={2} />);
    // Today's state means nothing for a habit that is not tracked now.
    expect(screen.queryByText('Not logged')).not.toBeInTheDocument();
    expect(screen.queryByText('Done')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select visible' }));
    vi.mocked(setHabitsArchived).mockResolvedValueOnce({ count: 1, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Some selected habits could not be restored.');
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restore' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toBeInTheDocument());
    expect(setHabitsArchived).toHaveBeenLastCalledWith(['one', 'two'], false);
  });
});
