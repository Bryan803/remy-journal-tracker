import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HabitForm } from '@/components/habits/HabitForm';
import { createHabit, updateHabit } from '@/actions/habits';
import { createCategory } from '@/actions/categories';

const replace = vi.fn();
const refresh = vi.fn();

vi.mock('@/actions/habits', () => ({
  createHabit: vi.fn(),
  updateHabit: vi.fn(),
}));

vi.mock('@/actions/categories', () => ({
  createCategory: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh }),
}));

describe('HabitForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects to the habit list after creating a habit', async () => {
    vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
    render(<HabitForm today="2026-08-05" categories={[]} />);

    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), {
      target: { value: 'Drink water' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Habit' }));

    await waitFor(() => expect(createHabit).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith('/habits');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('submits a count button step only for count habits', async () => {
    vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
    render(<HabitForm today="2026-08-05" categories={[]} />);
    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), { target: { value: 'Drink water' } });
    fireEvent.click(screen.getByRole('radio', { name: /Count/i }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Target' }), { target: { value: '2,5' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Button step' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Habit' }));
    await waitFor(() => expect(createHabit).toHaveBeenCalledWith(expect.objectContaining({ increment_step: 3, target_value: 2.5 })));
  });

  it('ignores rapid duplicate submissions while creation is pending', async () => {
    let resolveCreate: (value: unknown) => void;
    vi.mocked(createHabit).mockReturnValue(
      new Promise((resolve) => {
        resolveCreate = resolve;
      }) as never
    );
    render(<HabitForm today="2026-08-05" categories={[]} />);

    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), {
      target: { value: 'Read' },
    });
    const submit = screen.getByRole('button', { name: 'Create Habit' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(createHabit).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveCreate!({ data: { id: 'habit-1' }, error: null });
    });
  });

  it('updates the selected habit and returns to its detail page', async () => {
    vi.mocked(updateHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
    render(
      <HabitForm
        today="2026-08-05"
        categories={[]}
        habit={{
          id: 'habit-1',
          name: 'Read',
          description: null,
          type: 'yes_no',
          target_value: null,
          target_unit: null,
          schedule_type: 'daily',
          schedule_config: {},
          category_id: null,
        }}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), {
      target: { value: 'Read books' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update Habit' }));

    await waitFor(() => expect(updateHabit).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith('/habits/habit-1');
  });

  it('defaults a newly selected timed habit to a one-minute target', () => {
    render(<HabitForm today="2026-08-05" categories={[]} />);

    fireEvent.click(
      screen.getByRole('radio', {
        name: 'Timed Track time spent (e.g., 30 minutes meditation)',
      })
    );

    expect(screen.getByRole('spinbutton', { name: 'Target (minutes)' })).toHaveValue(1);
  });

  it('shows all six types and creates a clock-time habit', async () => {
    vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-time' }, error: null } as never);
    render(<HabitForm today="2026-08-05" categories={[]} />);

    expect(screen.getAllByRole('radio')).toHaveLength(6);
    fireEvent.click(screen.getByRole('radio', {
      name: /Clock time Enter a specific time when logging it/i,
    }));
    const targetTime = screen.getByLabelText(/target time/i);
    expect(targetTime).toBeRequired();

    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), {
      target: { value: 'Wake up' },
    });
    fireEvent.change(targetTime, { target: { value: '07:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Habit' }));

    await waitFor(() => expect(createHabit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'time', target_value: null, target_unit: null, target_time: '07:00' })
    ));
  });

  it('does not create a clock-time habit without a target time', async () => {
    render(<HabitForm today="2026-08-05" categories={[]} />);
    fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), {
      target: { value: 'Wake up' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /Clock time/i }));
    fireEvent.submit(screen.getByRole('button', { name: 'Create Habit' }).closest('form')!);

    expect(await screen.findByText(/choose a target time/i)).toBeVisible();
    expect(createHabit).not.toHaveBeenCalled();
  });

  it('creates and selects a category without leaving the habit form', async () => {
    vi.mocked(createCategory).mockResolvedValue({
      data: { id: 'category-1', name: 'Wellbeing', color: '#10b981' },
      error: null,
    } as never);
    render(<HabitForm today="2026-08-05" categories={[]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create a category' }));
    fireEvent.change(screen.getByPlaceholderText('Category name'), {
      target: { value: 'Wellbeing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

    await waitFor(() =>
      expect(createCategory).toHaveBeenCalledWith({
        name: 'Wellbeing',
        color: '#EF4444',
      })
    );
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Wellbeing');
    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));
    expect(screen.getByRole('option', { name: 'Wellbeing' })).toHaveAttribute('aria-selected', 'true');
  });

  it('pins the phone footer above the BottomNav instead of underneath it', () => {
    render(<HabitForm today="2026-08-05" categories={[]} />);
    const footer = screen.getByRole('button', { name: 'Create Habit' }).closest('.sticky') as HTMLElement;
    const list = footer.className.split(/\s+/);
    // BottomNav is h-16 plus the home-indicator inset; bottom-0 would sit behind it.
    expect(list).toContain('bottom-[calc(4rem+env(safe-area-inset-bottom))]');
    expect(list).not.toContain('bottom-0');
  });
  describe('Keep showing until done', () => {
    const label = 'Keep showing until done';
    const pickSchedule = (name: string) => {
      fireEvent.click(screen.getByRole('combobox', { name: 'Schedule' }));
      fireEvent.click(screen.getByRole('option', { name }));
    };
    const editHabit = (overrides: Record<string, unknown>) => ({ id: 'habit-1', name: 'Run', description: null, type: 'yes_no' as const, target_value: null, target_unit: null, schedule_type: 'specific_days' as const, schedule_config: { days: [1] }, category_id: null, carry_over: true, ...overrides });

    it('is offered only for specific days and every X days', () => {
      render(<HabitForm today="2026-08-05" categories={[]} />);
      expect(screen.queryByRole('checkbox', { name: new RegExp(label) })).toBeNull();
      pickSchedule('Specific days');
      expect(screen.getByRole('checkbox', { name: new RegExp(label) })).not.toBeChecked();
      expect(screen.getByText(/If you miss a scheduled day, it stays on Home until you tick it or the next scheduled day comes\. Ticking it late marks that day as done late\./)).toBeInTheDocument();
      pickSchedule('Every X days');
      expect(screen.getByRole('checkbox', { name: new RegExp(label) })).toBeInTheDocument();
      pickSchedule('Times per week');
      expect(screen.queryByRole('checkbox', { name: new RegExp(label) })).toBeNull();
    });

    it('creates a habit with it on', async () => {
      vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
      render(<HabitForm today="2026-08-05" categories={[]} />);
      fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), { target: { value: 'Run' } });
      pickSchedule('Every X days');
      fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(label) }));
      fireEvent.click(screen.getByRole('button', { name: 'Create Habit' }));
      await waitFor(() => expect(createHabit).toHaveBeenCalledWith(expect.objectContaining({ schedule_type: 'every_x_days', carry_over: true })));
    });

    it('round-trips the stored value on edit and can turn it off', async () => {
      vi.mocked(updateHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
      render(<HabitForm today="2026-08-05" categories={[]} habit={editHabit({})} />);
      const checkbox = screen.getByRole('checkbox', { name: new RegExp(label) });
      expect(checkbox).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Update Habit' }));
      await waitFor(() => expect(updateHabit).toHaveBeenLastCalledWith('habit-1', expect.objectContaining({ carry_over: true })));
      fireEvent.click(checkbox);
      fireEvent.click(screen.getByRole('button', { name: 'Update Habit' }));
      await waitFor(() => expect(updateHabit).toHaveBeenLastCalledWith('habit-1', expect.objectContaining({ carry_over: false })));
    });

    it('sends false when another schedule is chosen', async () => {
      vi.mocked(updateHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
      render(<HabitForm today="2026-08-05" categories={[]} habit={editHabit({})} />);
      pickSchedule('Every day');
      fireEvent.click(screen.getByRole('button', { name: 'Update Habit' }));
      await waitFor(() => expect(updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ schedule_type: 'daily', carry_over: false })));
    });
  });

  describe('saving what the form shows', () => {
    const stored = { id: 'habit-1', name: 'Water', description: null, type: 'count' as const, target_value: 3, target_unit: null, schedule_type: 'daily' as const, schedule_config: {}, category_id: 'cat-1' };
    const health = { id: 'cat-1', user_id: 'user-1', name: 'Health', color: '#22C55E', created_at: '' };
    const mount = (overrides: Record<string, unknown> = {}) => {
      vi.mocked(updateHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
      render(<HabitForm today="2026-08-05" categories={[health]} habit={{ ...stored, ...overrides }} />);
    };
    const pick = (field: string, option: string) => {
      fireEvent.click(screen.getByRole('combobox', { name: field }));
      fireEvent.click(screen.getByRole('option', { name: option }));
    };
    const save = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: /(Update|Create) Habit/ })); }); };
    const sent = () => vi.mocked(updateHabit).mock.lastCall![1];

    it('sends null when the category is cleared', async () => {
      mount();
      pick('Category', 'No category');
      await save();
      expect(sent().category_id).toBeNull();
    });

    it('starts an every X days habit on the profile day it is given', async () => {
      vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-1' }, error: null } as never);
      render(<HabitForm today="2026-12-26" categories={[]} />);
      fireEvent.change(screen.getByPlaceholderText('e.g., Drink water'), { target: { value: 'Run' } });
      pick('Schedule', 'Every X days');
      await save();
      expect(createHabit).toHaveBeenCalledWith(expect.objectContaining({ schedule_config: { interval: 2, start_date: '2026-12-26' } }));
    });

    it('keeps the count target and timed minutes apart', async () => {
      mount();
      const type = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }));
      type(/^Timed/);
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Target (minutes)' }), { target: { value: '30' } });
      type(/^Count/);
      expect(screen.getByRole('textbox', { name: 'Target' })).toHaveValue('3');
      await save();
      expect(sent().target_value).toBe(3);
      type(/^Timed/);
      expect(screen.getByRole('spinbutton', { name: 'Target (minutes)' })).toHaveValue(30);
      await save();
      expect(sent().target_value).toBe(1800);
    });

    it.each(['0', '-1', '', 'abc'])('refuses the count target "%s"', async (value) => {
      mount();
      fireEvent.change(screen.getByRole('textbox', { name: 'Target' }), { target: { value } });
      fireEvent.blur(screen.getByRole('textbox', { name: 'Target' }));
      await save();
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a target greater than 0.');
      expect(updateHabit).not.toHaveBeenCalled();
    });

    it.each(['count', 'timed'] as const)('asks for a target on a stored %s habit without one', async (type) => {
      mount({ type, target_value: null });
      await save();
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a target greater than 0.');
      expect(updateHabit).not.toHaveBeenCalled();
    });

    it('refuses specific days with no day chosen', async () => {
      mount({ schedule_type: 'specific_days', schedule_config: { days: [1] } });
      fireEvent.click(screen.getByRole('button', { name: 'Mon' }));
      await save();
      expect(screen.getByRole('alert')).toHaveTextContent('Choose at least one day.');
      expect(updateHabit).not.toHaveBeenCalled();
    });

    it('sends the private flag only when it was changed', async () => {
      mount({ is_private: true });
      await save();
      expect(sent().is_private).toBeUndefined();
      fireEvent.click(screen.getByRole('checkbox', { name: /Private habit/ }));
      await save();
      expect(sent().is_private).toBe(false);
    });
  });
});
