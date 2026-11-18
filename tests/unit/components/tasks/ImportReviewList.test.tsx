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

  it('flags a card whose name is already in Tasks, and a repeat within the paste', () => {
    render(<ImportReviewList items={[{ key: 1, value: value('Buy milk') }, { key: 2, value: value('Buy milk') }]} duplicates={['existing', 'paste']} onChange={vi.fn()} onRemove={vi.fn()} />);
    expect(screen.getByText('Already in Tasks')).toBeVisible();
    expect(screen.getByText('Duplicate')).toBeVisible();
    expect(screen.queryByText(/backlog/i)).not.toBeInTheDocument();
  });

  it('has no effort control, and editing a card keeps the parsed effort', () => {
    const onChange = vi.fn();
    render(<ImportReviewList items={[{ key: 1, value: { ...value('Buy milk'), effort: '3' } }]} duplicates={[null]} onChange={onChange} onRemove={vi.fn()} />);
    expect(screen.queryByLabelText('Effort')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(onChange).toHaveBeenCalledWith(1, { name: 'Buy milk', effort: '3', due_date: '', tags: [], priority: 'high' });
  });
});
