import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountHabit } from '@/components/habits/CountHabit';
import { HabitTodayProgress } from '@/components/habits/HabitTodayProgress';
import { InputHabit } from '@/components/habits/InputHabit';
import { TimedHabit } from '@/components/habits/TimedHabit';
import { TodayHabitList } from '@/components/habits/TodayHabitList';
import { useHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { EntryNoteEditor } from '@/components/entry-notes/EntryNoteEditor';
import { recordCompletion } from '@/lib/habits/completions';
import { uploadJournalImage } from '@/lib/storage/journal';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn(), updateHabitCompletionNote: vi.fn() }));
vi.mock('@/lib/storage/journal', () => ({
  createSignedJournalImageUrl: vi.fn(async () => ({ signedUrl: 'https://example.test/photo.jpg' })),
  uploadJournalImage: vi.fn(),
}));

const day = '2026-08-05';
const habit = { id: 'h', name: 'Water', type: 'count', target_value: 3, increment_step: 1, allow_over_target: false, schedule_type: 'daily', schedule_config: {}, created_at: '2026-08-01T00:00:00Z' } as unknown as Habit;
const row = { id: 'r', habit_id: 'h', completed_date: day, completed: true, value: 3, note: null, created_at: '2026-08-05T00:00:00Z' } as unknown as HabitCompletion;
const newer = { ...row, value: 8, submitted_at: '2026-08-05T11:00:00Z' };
const pending = () => vi.mocked(recordCompletion).mockReturnValue(new Promise(() => {}));
const lastValue = () => vi.mocked(recordCompletion).mock.lastCall?.[0].value;

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); pending(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('timer', () => {
  const timed = { ...habit, type: 'timed', target_value: 1800 } as Habit;
  const start = async (copies = 1) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-05T10:00:00Z'));
    render(<>{Array.from({ length: copies }, (_, index) => <section key={index} aria-label={`Copy ${index}`}><TimedHabit habit={timed} completion={null} dateKey={day} /></section>)}</>);
    await act(async () => { vi.advanceTimersByTime(0); });
    fireEvent.click(within(screen.getByRole('region', { name: 'Copy 0' })).getByRole('button', { name: 'Start timer' }));
  };
  const copy = (index: number) => within(screen.getByRole('region', { name: `Copy ${index}` }));

  it('counts the time a sleeping tab missed', async () => {
    await start();
    vi.setSystemTime(new Date('2026-08-05T10:10:00Z'));
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText('10:01')).toBeInTheDocument();
  });

  it.each(['Pause timer', 'Stop and save timer'])('%s right after waking keeps the slept time', async (name) => {
    await start();
    vi.setSystemTime(new Date('2026-08-05T10:10:00Z'));
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText('10:00')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(`ramy_timer_h_${day}`)!)).toMatchObject({ state: 'paused', elapsed: 600 });
  });

  it('keeps both mounted copies on the same session', async () => {
    await start(2);
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(copy(1).getByText('0:05')).toBeInTheDocument();
    fireEvent.click(copy(1).getByRole('button', { name: 'Pause timer' }));
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(copy(0).getByRole('button', { name: 'Resume timer' })).toBeInTheDocument();
    expect(copy(0).getByText('0:05')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(`ramy_timer_h_${day}`)!)).toMatchObject({ state: 'paused', elapsed: 5 });
  });

  it('loads a running session stored before a reload', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-05T10:00:00Z'));
    localStorage.setItem(`ramy_timer_h_${day}`, JSON.stringify({ elapsed: 30, state: 'running', lastTick: Date.parse('2026-08-05T09:59:00Z') }));
    render(<TimedHabit habit={timed} completion={null} dateKey={day} />);
    await act(async () => { vi.advanceTimersByTime(0); });
    expect(screen.getByText('1:30')).toBeInTheDocument();
  });
});

describe('newer server rows', () => {
  it('reach the shared store', () => {
    const { result, rerender } = renderHook(({ rows }) => useHabitCompletionStore(rows), { initialProps: { rows: [row] } });
    rerender({ rows: [newer] });
    expect(result.current.completions[0].value).toBe(8);
  });

  it('do not replace a tap that is still saving', () => {
    const { result, rerender } = renderHook(({ rows }) => useHabitCompletionStore(rows), { initialProps: { rows: [row] } });
    act(() => result.current.store.request(habit, day, { completed: false, value: 1 }));
    rerender({ rows: [newer] });
    expect(result.current.completions[0].value).toBe(1);
  });

  it('reach a list that owns its store', () => {
    const list = (rows: HabitCompletion[]) => <TodayHabitList habits={[habit]} completions={rows} dateKey={day} timeZone="UTC" userId="u" />;
    const { rerender } = render(list([row]));
    rerender(list([newer]));
    expect(screen.getByText('8 / 3')).toBeInTheDocument();
  });

  it('reach the habit detail control', () => {
    const detail = (current: HabitCompletion) => <HabitTodayProgress habit={habit} completion={current} dateKey={day} userId="u" />;
    const { rerender } = render(detail(row));
    rerender(detail(newer));
    expect(screen.getByText('8 / 3')).toBeInTheDocument();
  });
});

describe('count limit', () => {
  const increase = () => fireEvent.click(screen.getByRole('button', { name: /increase/i }));

  it('stops at the target when going over is off', () => {
    render(<CountHabit habit={habit} completion={{ ...row, value: 2 }} dateKey={day} />);
    increase();
    increase();
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(lastValue()).toBe(3);
    const input = screen.getByRole('textbox', { name: /Add to or subtract from/ });
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
  });

  it('leaves a value above the target until it is lowered', () => {
    render(<CountHabit habit={habit} completion={{ ...row, value: 5 }} dateKey={day} />);
    increase();
    expect(recordCompletion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /decrease/i }));
    expect(lastValue()).toBe(4);
  });

  it('goes past the target when allowed', () => {
    render(<CountHabit habit={{ ...habit, allow_over_target: true }} completion={row} dateKey={day} />);
    increase();
    expect(lastValue()).toBe(4);
  });
});

describe('input entry', () => {
  const input = { ...habit, type: 'input', target_value: null } as Habit;
  const open = (completion: HabitCompletion | null) => {
    render(<InputHabit habit={input} completion={completion} dateKey={day} userId="u" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add entry for Water' }));
  };
  const cleared = { habitId: 'h', dateKey: day, completed: false };

  it('can be saved after clearing its text', () => {
    open({ ...row, value: null, input_text: 'Old words' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(recordCompletion).toHaveBeenCalledWith(cleared);
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('can be saved after removing its image', async () => {
    open({ ...row, value: null, input_image_url: 'u/photo.jpg' });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove image' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(recordCompletion).toHaveBeenCalledWith(cleared);
  });

  it('cannot be saved while brand new and empty', () => {
    open(null);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says when an image upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(uploadJournalImage).mockResolvedValue({ data: null, error: new Error('nope') } as never);
    open(null);
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not upload the image.');
    vi.mocked(console.error).mockRestore();
  });
});

describe('entry note editor', () => {
  const editor = (note: string, open = true) => <EntryNoteEditor label="Water" initialNote={note} open={open} onSave={async (value) => value} />;

  it('follows a newer saved note while untouched', () => {
    const { rerender } = render(editor('old', false));
    rerender(editor('new', false));
    rerender(editor('new'));
    expect(screen.getByRole('textbox')).toHaveValue('new');
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
  });

  it('keeps typed text when a newer note arrives', () => {
    const { rerender } = render(editor('old'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'mine' } });
    rerender(editor('new'));
    expect(screen.getByRole('textbox')).toHaveValue('mine');
    expect(screen.getByRole('button', { name: 'Save note' })).toBeEnabled();
  });
});
