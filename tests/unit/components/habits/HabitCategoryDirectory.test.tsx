import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HabitCategoryDirectory } from '@/components/habits/HabitCategoryDirectory';
import type { Category } from '@/types/database';

const category: Category = { id: 'health', user_id: 'user', name: 'Health', color: '#4f8a68', created_at: '' };

describe('HabitCategoryDirectory', () => {
  it('shows category folders and their habit counts before the habit list', () => {
    render(<HabitCategoryDirectory categories={[category]} counts={{ health: 2, uncategorized: 1 }} totalCount={3} />);
    expect(screen.getByRole('link', { name: /All habits 3 habits/ })).toHaveAttribute('href', '/habits?category=all');
    expect(screen.getByRole('link', { name: /Health 2 habits/ })).toHaveAttribute('href', '/habits?category=health');
    expect(screen.getByRole('link', { name: /Uncategorized 1 habit/ })).toHaveAttribute('href', '/habits?category=uncategorized');
  });
});
