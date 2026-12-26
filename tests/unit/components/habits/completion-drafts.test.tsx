import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { HabitCompletionContext, createHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { TimeHabit } from '@/components/habits/TimeHabit';
import { InputHabit } from '@/components/habits/InputHabit';
import { TrackerHabit } from '@/components/habits/TrackerHabit';
import { recordCompletion } from '@/lib/habits/completions';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/lib/storage/journal', () => ({ createSignedJournalImageUrl: vi.fn(), uploadJournalImage: vi.fn() }));
const habit = { id: 'h', name: 'Habit', type: 'time', target_time: '08:00' } as Habit;
const day = '2026-08-03';
const saved = { id: 'c', habit_id: 'h', completed_date: day, completed: true, completed_time: '08:30', input_text: 'Saved text', value: 12 } as HabitCompletion;
beforeEach(() => vi.clearAllMocks());

it.each(['time', 'input', 'tracker'] as const)('%s keeps the untouched responsive copy current and preserves its dirty draft', async type => {
  const h = { ...habit, type, tracker_mode: 'number' as const };
  const store = createHabitCompletionStore([]);
  const control = type === 'time' ? <TimeHabit habit={h} completion={null} dateKey={day} /> : type === 'input' ? <InputHabit habit={h} completion={null} dateKey={day} userId="u" /> : <TrackerHabit habit={h} completion={null} dateKey={day} />;
  render(<HabitCompletionContext.Provider value={store}><section aria-label="First">{control}</section><section aria-label="Second">{control}</section></HabitCompletionContext.Provider>);
  const first = within(screen.getByRole('region', { name: 'First' }));
  const second = within(screen.getByRole('region', { name: 'Second' }));
  if (type === 'input') { fireEvent.click(first.getByRole('button', { name: 'Add entry for Habit' })); fireEvent.click(second.getByRole('button', { name: 'Add entry for Habit' })); }
  const field = (copy: typeof first) => type === 'time' ? copy.getByLabelText('Completion time for Habit') : type === 'input' ? copy.getByPlaceholderText('Enter your response...') : copy.getByRole('textbox');
  const value = type === 'time' ? '08:30' : type === 'input' ? 'Saved text' : '12';
  fireEvent.change(field(first), { target: { value: type === 'tracker' ? '+12' : value } });
  let resolve!: (result: Awaited<ReturnType<typeof recordCompletion>>) => void;
  vi.mocked(recordCompletion).mockReturnValue(new Promise(res => { resolve = res; }));
  fireEvent.click(first.getByRole('button', { name: type === 'time' ? 'Save time' : type === 'input' ? 'Save' : 'Save value' }));
  expect(field(second)).toHaveValue(value);
  const dirty = type === 'time' ? '09:45' : '99';
  fireEvent.change(field(second), { target: { value: dirty } });
  await act(async () => resolve({ data: saved, error: null }));
  expect(field(second)).toHaveValue(dirty);
  if (type === 'tracker') {
    expect(field(first)).toHaveValue('12');
    fireEvent.change(field(second), { target: { value: '9' } });
    vi.mocked(recordCompletion).mockReturnValue(new Promise(res => { resolve = res; }));
    fireEvent.click(second.getByRole('button', { name: 'Save value' }));
    expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'h', dateKey: day, completed: true, trackerValue: 9 });
    expect(field(first)).toHaveValue('9');
    await act(async () => resolve({ data: { ...saved, value: 9 }, error: null }));
    expect(field(first)).toHaveValue('9');
    expect(field(second)).toHaveValue('9');
  }
});

it('asks a new day to wait while an entry or its note holds unsaved text', () => {
  const { container } = render(<InputHabit habit={{ ...habit, type: 'input' }} completion={saved} dateKey={day} userId="u" />);
  const waits = () => container.querySelector('[data-unsaved]') !== null;
  const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Add entry for Habit' }));
  const entry = screen.getByPlaceholderText('Enter your response...');
  expect(waits()).toBe(false);
  type(entry, 'New text');
  expect(waits()).toBe(true);
  type(entry, 'Saved text');
  expect(waits()).toBe(false);
  const noteToggle = screen.getByRole('button', { name: /note/i });
  fireEvent.click(noteToggle);
  type(screen.getByLabelText('Note for Habit'), 'Felt good');
  expect(waits()).toBe(true);
  fireEvent.click(noteToggle);
  expect(screen.queryByLabelText('Note for Habit')).not.toBeInTheDocument();
  expect(waits()).toBe(true);
});

it('keeps a failed number draft available and Retry saves its submitted value', async () => {
  const h = { ...habit, type: 'tracker' as const, tracker_mode: 'number' as const };
  vi.mocked(recordCompletion).mockResolvedValueOnce({ data: null, error: new Error('save failed') }).mockResolvedValueOnce({ data: saved, error: null });
  render(<TrackerHabit habit={h} completion={null} dateKey={day} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save value' }));
  await screen.findByRole('alert'); expect(screen.getByRole('textbox')).toHaveValue('12');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(recordCompletion).toHaveBeenLastCalledWith({ habitId: 'h', dateKey: day, completed: true, trackerValue: 12 });
  await act(async () => {});
});
