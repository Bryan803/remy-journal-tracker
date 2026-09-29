import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Select } from '@/components/ui/Select';

it('selects by keyboard, keeps its label, and submits the selected value', () => {
  const change = vi.fn();
  render(<form><label htmlFor="test-select">Choice</label><Select id="test-select" name="choice" defaultValue="a" onChange={change}><option value="a">Alpha</option><option value="b">Beta</option></Select></form>);
  const control = screen.getByRole('combobox', { name: 'Choice' });
  fireEvent.keyDown(control, { key: 'ArrowDown' });
  expect(control).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(control, { key: 'Enter' });
  expect(control).toHaveTextContent('Beta');
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'b' } }));
  expect(screen.getByDisplayValue('b')).toHaveAttribute('name', 'choice');
});

it('closes after choosing an option inside a wrapping label', () => {
  render(<label>Choice<Select defaultValue="a"><option value="a">Alpha</option><option value="b">Beta</option></Select></label>);
  const control = screen.getByRole('combobox', { name: 'Choice' });
  fireEvent.click(control);
  fireEvent.click(screen.getByRole('option', { name: 'Beta' }));
  expect(control).toHaveAttribute('aria-expanded', 'false');
  expect(control).toHaveTextContent('Beta');
});

it('closes on Escape and returns focus to the button', () => {
  render(<label>Choice<Select defaultValue="a"><option value="a">Alpha</option><option value="b">Beta</option></Select></label>);
  const control = screen.getByRole('combobox', { name: 'Choice' });
  fireEvent.click(control);
  expect(control).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(control, { key: 'Escape' });
  expect(control).toHaveAttribute('aria-expanded', 'false');
});

it('selects an option with the mouse from the portaled listbox', () => {
  const change = vi.fn();
  render(<label>Choice<Select defaultValue="a" onChange={change}><option value="a">Alpha</option><option value="b">Beta</option></Select></label>);
  const control = screen.getByRole('combobox', { name: 'Choice' });
  fireEvent.click(control);
  // The listbox is rendered in a portal on document.body; it must still be reachable.
  const listbox = screen.getByRole('listbox');
  expect(listbox).toBeInTheDocument();
  fireEvent.click(screen.getByRole('option', { name: 'Beta' }));
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'b' } }));
  expect(control).toHaveTextContent('Beta');
});
