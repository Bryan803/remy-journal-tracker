import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HabitList, type HabitWithCategory } from '@/components/habits/HabitList';
import type { HabitCompletion } from '@/types/database';

vi.mock('@/actions/habits', () => ({ deleteHabits: vi.fn() }));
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
