import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickAdd } from '@/components/tasks/QuickAdd';

const ok = () => vi.fn().mockResolvedValue({ error: null });
const box = () => screen.getByRole('textbox', { name: 'Add a task' });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const pressEnter = () => fireEvent.keyDown(box(), { key: 'Enter' });

describe('QuickAdd', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Enter adds the typed name, clears the box and keeps focus', async () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    box().focus();
    type('  Call the bank ');
    pressEnter();
    expect(onAdd).toHaveBeenCalledWith(['Call the bank']);
    expect(box()).toHaveValue('');
    expect(box()).toHaveFocus();
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('several tasks can be entered in a row without waiting for the first to save', () => {
    const onAdd = vi.fn(() => new Promise<{ error: Error | null }>(() => {}));
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('One'); pressEnter();
    type('Two'); pressEnter();
    expect(onAdd.mock.calls).toEqual([[['One']], [['Two']]]);
  });

  it('blank Enter does nothing', () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('   ');
    pressEnter();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('Shift+Enter does not submit', () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('Call the bank');
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('a failed save restores the text and shows an inline error with Retry', async () => {
    const onAdd = vi.fn().mockResolvedValueOnce({ error: new Error('offline') }).mockResolvedValueOnce({ error: null });
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('Call the bank');
    pressEnter();
    expect(box()).toHaveValue('');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(box()).toHaveValue('Call the bank');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onAdd).toHaveBeenLastCalledWith(['Call the bank']);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(box()).toHaveValue('');
  });

  it('a failed save never overwrites what was typed in the meantime', async () => {
    const onAdd = vi.fn().mockResolvedValue({ error: new Error('offline') });
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('Call the bank');
    pressEnter();
    type('Renew passport');
    await screen.findByRole('alert');
    expect(box()).toHaveValue('Call the bank\nRenew passport');
  });

  it('pasting three lines offers "Add 3 tasks" and confirming adds three names', () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type('- Buy milk\n\n- [ ] Call plumber\n3. Renew passport');
    fireEvent.click(screen.getByRole('button', { name: 'Add 3 tasks' }));
    expect(onAdd).toHaveBeenCalledWith(['Buy milk', 'Call plumber', 'Renew passport']);
    expect(box()).toHaveValue('');
  });

  it('a paste of more than 500 lines adds the first 500 and keeps the rest in the box', () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    type(Array.from({ length: 502 }, (_, i) => `t${i}`).join('\n'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 500 tasks' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][0]).toHaveLength(500);
    expect(onAdd.mock.calls[0][0][499]).toBe('t499');
    expect(box()).toHaveValue('t500\nt501');
    expect(screen.getByRole('status')).toHaveTextContent('Added the first 500. The rest is still in the box.');
    pressEnter();
    expect(onAdd).toHaveBeenLastCalledWith(['t500', 't501']);
    expect(box()).toHaveValue('');
    expect(screen.queryByText(/Added the first 500/)).not.toBeInTheDocument();
  });

  it('a name over 200 characters is never cut: it cannot be added and the box says why', () => {
    const onAdd = ok();
    render(<QuickAdd onAdd={onAdd} placeholder="Add a task…" />);
    const long = 'x'.repeat(201);
    type(`One\n${long}`);
    expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Task names can be up to 200 characters. Shorten the long one to add.');
    pressEnter();
    expect(onAdd).not.toHaveBeenCalled();
    expect(box()).toHaveValue(`One\n${long}`);
    type('x'.repeat(200));
    pressEnter();
    expect(onAdd).toHaveBeenCalledWith(['x'.repeat(200)]);
  });

  it('a single line shows a plain Add button', () => {
    render(<QuickAdd onAdd={ok()} placeholder="Add a task…" />);
    expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    type('One');
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  it('does not take focus on load by default', () => {
    render(<QuickAdd onAdd={ok()} placeholder="Add a task…" />);
    expect(box()).not.toHaveAttribute('autofocus');
    expect(box()).not.toHaveFocus();
  });

  it('autoFocusDesktop focuses only with a fine pointer', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }));
    const { unmount } = render(<QuickAdd onAdd={ok()} placeholder="Add a task…" autoFocusDesktop />);
    expect(box()).not.toHaveFocus();
    unmount();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: /pointer: fine/.test(query), media: query }));
    render(<QuickAdd onAdd={ok()} placeholder="Add a task…" autoFocusDesktop />);
    expect(box()).toHaveFocus();
  });
});
