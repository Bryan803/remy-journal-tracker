import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CategoryManager } from '@/components/settings/CategoryManager';

vi.mock('@/actions/categories', () => ({ createCategory: vi.fn(), updateCategory: vi.fn(), deleteCategory: vi.fn() }));

const category = (id: string, name: string, color: string) => ({ id, user_id: 'user-1', name, color, created_at: '' });

describe('CategoryManager edit dialog', () => {
  it('starts from the chosen category each time, without an earlier draft', () => {
    render(<CategoryManager initialCategories={[category('a', 'Fitness', '#3B82F6'), category('b', 'Health', '#22C55E')]} />);
    const edit = (index: number) => fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[index]);
    const name = () => screen.getByRole('textbox', { name: 'Name' });

    edit(0);
    expect(name()).toHaveValue('Fitness');
    expect(screen.getByRole('button', { name: 'Choose color #3B82F6' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(name(), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    edit(1);
    expect(name()).toHaveValue('Health');
    expect(screen.getByRole('button', { name: 'Choose color #22C55E' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    edit(0);
    expect(name()).toHaveValue('Fitness');
  });
});
