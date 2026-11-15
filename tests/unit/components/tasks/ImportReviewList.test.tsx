import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImportReviewList } from '@/components/tasks/ImportReviewList';

const value = (name: string) => ({ name, effort: '', due_date: '', tags: [], priority: 'normal' as const });

describe('ImportReviewList', () => {
  it('names each remove button by position and task name', () => {
    const onRemove = vi.fn();
    render(<ImportReviewList items={[{ key: 7, value: value(' Buy milk ') }, { key: 9, value: value('  ') }]} duplicates={[null, null]} onChange={vi.fn()} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove task 1: Buy milk' }));
    expect(onRemove).toHaveBeenCalledWith(7);
    expect(screen.getByRole('button', { name: 'Remove task 2' })).toBeInTheDocument();
  });
});
