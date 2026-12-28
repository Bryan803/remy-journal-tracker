import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeBreakControls } from '@/components/home/useHomeBreakControls';
import { markBreakDay, unmarkBreakDay, restoreBreakDay, createBreak } from '@/actions/breaks';
import type { BreakRecord } from '@/lib/breaks';

vi.mock('@/actions/breaks', () => ({ markBreakDay: vi.fn(), unmarkBreakDay: vi.fn(), restoreBreakDay: vi.fn(), createBreak: vi.fn(), updateBreak: vi.fn() }));
const changed = vi.fn();
const left = { id: 'left', start_date: '2026-12-20', end_date: '2026-12-23', label: 'Trip' };
const right = { id: 'right', start_date: '2026-12-25', end_date: '2027-01-03', label: 'Family' };
const snapshot = { day: '2026-12-24', before: [left, right], after: [{ ...left, end_date: right.end_date }] };
function Harness({ day = snapshot.day, onBreak = false, covering }: { day?: string; onBreak?: boolean; covering?: BreakRecord }) {
  const { controls, dialog } = useHomeBreakControls({ day, onBreak, covering, onChanged: changed });
  return <>{controls}{dialog}</>;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(markBreakDay).mockResolvedValue({ data: { snapshot, changed: true, summary: 'Break added.' }, error: null });
  vi.mocked(unmarkBreakDay).mockResolvedValue({ data: { snapshot, changed: true, summary: 'Break removed.' }, error: null });
  vi.mocked(restoreBreakDay).mockResolvedValue({ data: { restored: true }, error: null });
});
describe('Home break controls', () => {
  it.each(['2026-12-23', '2026-12-24', '2026-12-25'].flatMap((day) => [false, true].map((onBreak) => ({ day, onBreak }))))('acts on viewed $day with break=$onBreak', async ({ day, onBreak }) => {
    render(<Harness day={day} onBreak={onBreak} />);
    fireEvent.click(screen.getByRole('button', { name: onBreak ? 'Remove break' : 'Take a break' }));
    await waitFor(() => expect(onBreak ? unmarkBreakDay : markBreakDay).toHaveBeenCalledWith(day));
  });
  it('passes the exact snapshot to Undo and restores both labelled breaks', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Take a break' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(restoreBreakDay).toHaveBeenCalledWith(snapshot));
    expect(vi.mocked(restoreBreakDay).mock.calls[0][0]).toBe(snapshot);
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith(snapshot.after, snapshot.before));
  });
  it('shows refused Undo without restoring local state', async () => {
    vi.mocked(restoreBreakDay).mockResolvedValue({ data: null, error: new Error('Your breaks have changed since.') });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Take a break' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Your breaks have changed since.')).toBeInTheDocument();
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it('leaves the day unchanged on failure', async () => {
    vi.mocked(markBreakDay).mockResolvedValue({ data: null, error: new Error('Save failed') });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Take a break' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(changed).not.toHaveBeenCalled();
  });
  it('sends one call for double taps', async () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Take a break' });
    fireEvent.click(button); fireEvent.click(button);
    await screen.findByRole('button', { name: 'Undo' });
    expect(markBreakDay).toHaveBeenCalledTimes(1);
  });
  it('prefills new dates and keeps overlap errors inside the dialog', async () => {
    vi.mocked(createBreak).mockResolvedValue({ data: null, error: new Error('This overlaps another break.') });
    render(<Harness day="2026-11-10" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick dates' }));
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-11-10');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-11-10');
    fireEvent.click(screen.getByRole('button', { name: 'Save break' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This overlaps another break.');
    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('alert'));
    expect(changed).not.toHaveBeenCalled();
  });
  it('prefills the full covering range and label across months', () => {
    render(<Harness onBreak covering={right} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit dates' }));
    expect(screen.getByLabelText('Start date')).toHaveValue(right.start_date);
    expect(screen.getByLabelText('End date')).toHaveValue(right.end_date);
    expect(screen.getByLabelText(/Label/)).toHaveValue('Family');
  });
});

it('clears errors on Cancel and when changing day', async () => {
  vi.mocked(createBreak).mockResolvedValue({ data: null, error: new Error('Overlap') });
  vi.mocked(markBreakDay).mockResolvedValue({ data: null, error: new Error('Save failed') });
  const view = render(<Harness />);
  fireEvent.click(screen.getByText('Pick dates'));
  fireEvent.click(screen.getByText('Save break'));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Take a break'));
  await screen.findByRole('alert');
  view.rerender(<Harness day="2026-12-25" />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
