import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BreaksManager } from '@/components/settings/BreaksManager';
import { createBreak, deleteBreak, updateBreak } from '@/actions/breaks';
import type { UserBreak } from '@/types/database';

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/actions/breaks', () => ({ createBreak: vi.fn(), updateBreak: vi.fn(), deleteBreak: vi.fn() }));

const make = (id: string, start_date: string, end_date: string, label: string | null = null): UserBreak => ({ id, user_id: 'u', start_date, end_date, label, created_at: '', updated_at: '' });
const upcoming = make('up', '2026-11-20', '2026-11-22', 'Trip with friends');
const past = make('old', '2026-10-01', '2026-10-03', 'Sleepover');

beforeEach(() => vi.clearAllMocks());

describe('BreaksManager', () => {
  it('lists upcoming breaks and keeps past ones in a collapsed section', () => {
    render(<BreaksManager initialBreaks={[past, upcoming]} todayKey="2026-11-15" />);
    expect(screen.getByText('Trip with friends')).toBeVisible();
    const pastSection = screen.getByText(/Past breaks \(1\)/).closest('details')!;
    expect(pastSection).not.toHaveAttribute('open');
  });

  it('opens the add form with today as the dates and focuses the start date when startOpen', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" startOpen />);
    const dialog = screen.getByRole('dialog', { name: 'Add a break' });
    const start = within(dialog).getByLabelText('Start date');
    expect(start).toHaveValue('2026-11-15');
    expect(within(dialog).getByLabelText('End date')).toHaveValue('2026-11-15');
    expect(start).toHaveFocus();
  });

  it('returns focus to Add a break and drops ?add=1 when the auto-opened dialog closes', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" startOpen />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a break' })).toHaveFocus();
    expect(replace).toHaveBeenCalledWith('/settings/breaks', { scroll: false });
  });

  it('does not touch the URL when a dialog opened by the button closes', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a break' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(replace).not.toHaveBeenCalled();
  });

  it('stays closed without startOpen', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a calm empty state', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" />);
    expect(screen.getByText(/no breaks/i)).toBeVisible();
  });

  it('adds a break from labelled date fields', async () => {
    vi.mocked(createBreak).mockResolvedValue({ data: upcoming, error: null });
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a break' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Start date'), { target: { value: '2026-11-20' } });
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2026-11-22' } });
    fireEvent.change(within(dialog).getByLabelText(/label/i), { target: { value: 'Trip with friends' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save break' }));
    await waitFor(() => expect(createBreak).toHaveBeenCalledWith({ startDate: '2026-11-20', endDate: '2026-11-22', label: 'Trip with friends' }));
    expect(await screen.findByText('Trip with friends')).toBeVisible();
  });

  it('shows the server error, such as an overlap', async () => {
    vi.mocked(createBreak).mockResolvedValue({ data: null, error: new Error('This overlaps another break.') });
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a break' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Start date'), { target: { value: '2026-11-20' } });
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2026-11-22' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save break' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This overlaps another break.');
  });

  it('edits an existing break', async () => {
    vi.mocked(updateBreak).mockResolvedValue({ data: { ...upcoming, end_date: '2026-11-25' }, error: null });
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: /^Edit Trip with friends/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2026-11-25' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save break' }));
    await waitFor(() => expect(updateBreak).toHaveBeenCalledWith('up', { startDate: '2026-11-20', endDate: '2026-11-25', label: 'Trip with friends' }));
  });

  it('confirms before deleting', async () => {
    vi.mocked(deleteBreak).mockResolvedValue({ error: null });
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: /^Delete Trip with friends/ }));
    expect(deleteBreak).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteBreak).toHaveBeenCalledWith('up'));
    await waitFor(() => expect(screen.queryByText('Trip with friends')).not.toBeInTheDocument());
  });

  // M7
  it('names Edit and Delete after the break and its dates', () => {
    render(<BreaksManager initialBreaks={[upcoming, make('plain', '2026-12-01', '2026-12-01')]} todayKey="2026-11-15" />);
    expect(screen.getByRole('button', { name: 'Edit Trip with friends, 20 Nov 2026 to 22 Nov 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Trip with friends, 20 Nov 2026 to 22 Nov 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit break, 1 Dec 2026' })).toBeInTheDocument();
  });

  it('shows an error and keeps the break when deleting fails', async () => {
    vi.mocked(deleteBreak).mockResolvedValue({ error: new Error('down') });
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    fireEvent.click(screen.getByRole('button', { name: /^Delete Trip with friends/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete this break. Please try again.");
    expect(screen.getByText('Trip with friends')).toBeInTheDocument();
  });

  // L3a
  async function failDelete() {
    vi.mocked(deleteBreak).mockResolvedValue({ error: new Error('down') });
    fireEvent.click(screen.getByRole('button', { name: /^Delete Trip with friends/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await screen.findByRole('alert');
  }

  it('clears a stale delete error when the add form opens', async () => {
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    await failDelete();
    fireEvent.click(screen.getByRole('button', { name: 'Add a break' }));
    expect(screen.queryByText("Couldn't delete this break. Please try again.")).not.toBeInTheDocument();
  });

  it('clears a stale delete error when another delete starts', async () => {
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    await failDelete();
    fireEvent.click(screen.getByRole('button', { name: /^Delete Trip with friends/ }));
    expect(screen.queryByText("Couldn't delete this break. Please try again.")).not.toBeInTheDocument();
  });

  it('clears a stale delete error after a later successful save', async () => {
    vi.mocked(updateBreak).mockResolvedValue({ data: { ...upcoming, end_date: '2026-11-25' }, error: null });
    render(<BreaksManager initialBreaks={[upcoming]} todayKey="2026-11-15" />);
    await failDelete();
    fireEvent.click(screen.getByRole('button', { name: /^Edit Trip with friends/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save break' }));
    await waitFor(() => expect(updateBreak).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText("Couldn't delete this break. Please try again.")).not.toBeInTheDocument();
  });

  it('shows an error state instead of the empty state when breaks could not load', () => {
    render(<BreaksManager initialBreaks={[]} todayKey="2026-11-15" loadError />);
    expect(screen.queryByText(/no breaks planned/i)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load your breaks/i);
  });
});
