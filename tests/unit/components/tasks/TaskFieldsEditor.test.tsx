import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TaskFieldsEditor, toTaskInput, type TaskFieldsValue } from '@/components/tasks/TaskFieldsEditor';

function Harness({ initial }: { initial?: Partial<TaskFieldsValue> }) {
  const [value, setValue] = useState<TaskFieldsValue>({ name: 'x', effort: '', due_date: '', tags: [], priority: 'normal', ...initial });
  return <><TaskFieldsEditor idPrefix="t" value={value} onChange={setValue} /><output data-testid="out">{JSON.stringify(value)}</output></>;
}
const out = () => JSON.parse(screen.getByTestId('out').textContent!) as TaskFieldsValue;
const addTag = (text: string, key = 'Enter') => { const input = screen.getByLabelText('Add tag'); fireEvent.change(input, { target: { value: text } }); fireEvent.keyDown(input, { key }); };

describe('TaskFieldsEditor', () => {
  it('adds lowercased tags on Enter or comma and removes them with the x button', () => {
    render(<Harness />);
    addTag('Work'); addTag('Home', ',');
    expect(out().tags).toEqual(['work', 'home']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag work' }));
    expect(out().tags).toEqual(['home']);
  });

  it('rejects tags over 32 characters and more than 10 tags with an inline message', () => {
    render(<Harness />);
    addTag('a'.repeat(33));
    expect(screen.getByRole('alert')).toHaveTextContent(/32 characters/);
    expect(out().tags).toEqual([]);
  });

  it('blocks an 11th tag', () => {
    render(<Harness initial={{ tags: Array.from({ length: 10 }, (_, i) => `t${i}`) }} />);
    addTag('extra');
    expect(screen.getByRole('alert')).toHaveTextContent(/10 tags/);
    expect(out().tags).toHaveLength(10);
  });

  it('priority is a radio group', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Priority' })).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: 'Low' }));
    expect(out().priority).toBe('low');
    expect(screen.getByRole('radio', { name: 'Low' })).toBeChecked();
  });

  it('priority radios use a roving tabindex: only the checked one is tabbable', () => {
    render(<Harness />);
    expect(screen.getByRole('radio', { name: 'Normal' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Low' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('radio', { name: 'High' })).toHaveAttribute('tabindex', '-1');
  });

  it('arrow keys move, select and focus the next/previous priority, wrapping at the ends', () => {
    render(<Harness />);
    const radio = (name: string) => screen.getByRole('radio', { name });
    fireEvent.keyDown(radio('Normal'), { key: 'ArrowRight' });
    expect(out().priority).toBe('high');
    expect(radio('High')).toHaveFocus();
    expect(radio('High')).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(radio('High'), { key: 'ArrowDown' });
    expect(out().priority).toBe('low');
    expect(radio('Low')).toHaveFocus();
    fireEvent.keyDown(radio('Low'), { key: 'ArrowLeft' });
    expect(out().priority).toBe('high');
    fireEvent.keyDown(radio('High'), { key: 'ArrowUp' });
    expect(out().priority).toBe('normal');
    expect(radio('Normal')).toHaveFocus();
  });

  it('has no effort control, but the effort value still reaches the action payload', () => {
    render(<Harness initial={{ effort: '4' }} />);
    expect(screen.queryByLabelText('Effort')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-11-20' } });
    expect(out().effort).toBe('4');
    expect(toTaskInput(out())).toEqual({ name: 'x', effort: 4, due_date: '2026-11-20', tags: [], priority: 'normal' });
  });

  it('shows the note field only when the value carries a note', () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
    unmount();
    render(<Harness initial={{ note: 'Bring both forms' }} />);
    const note = screen.getByLabelText('Note');
    expect(note).toBeInstanceOf(HTMLTextAreaElement);
    fireEvent.change(note, { target: { value: 'Bring all three' } });
    expect(out().note).toBe('Bring all three');
  });

  it('the name wraps instead of scrolling, and never takes a line break', () => {
    render(<Harness />);
    const name = screen.getByLabelText('Task name');
    expect(name).toBeInstanceOf(HTMLTextAreaElement);
    fireEvent.change(name, { target: { value: 'two\nlines' } });
    expect(out().name).toBe('two lines');
  });

  it('reports when the name or note is left, and shows a field error', () => {
    const onCommit = vi.fn();
    render(<TaskFieldsEditor idPrefix="t" value={{ name: 'x', effort: '', due_date: '', tags: [], priority: 'normal', note: '' }} onChange={vi.fn()} onCommit={onCommit} errors={{ note: 'Too long.' }} />);
    fireEvent.blur(screen.getByLabelText('Task name'));
    expect(onCommit).toHaveBeenLastCalledWith('name');
    fireEvent.blur(screen.getByLabelText('Note'));
    expect(onCommit).toHaveBeenLastCalledWith('note');
    expect(screen.getByRole('alert')).toHaveTextContent('Too long.');
    expect(screen.getByLabelText('Note')).toHaveAttribute('aria-invalid', 'true');
  });
});
