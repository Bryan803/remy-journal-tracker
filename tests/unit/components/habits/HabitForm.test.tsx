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
    render(<HabitForm categories={[]} />);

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
    render(<HabitForm categories={[]} />);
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
    render(<HabitForm categories={[]} />);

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
    render(<HabitForm categories={[]} />);

    fireEvent.click(
      screen.getByRole('radio', {
        name: 'Timed Track time spent (e.g., 30 minutes meditation)',
      })
    );

    expect(screen.getByRole('spinbutton', { name: 'Target (minutes)' })).toHaveValue(1);
  });

  it('shows all six types and creates a clock-time habit', async () => {
    vi.mocked(createHabit).mockResolvedValue({ data: { id: 'habit-time' }, error: null } as never);
    render(<HabitForm categories={[]} />);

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
    render(<HabitForm categories={[]} />);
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
    render(<HabitForm categories={[]} />);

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
    render(<HabitForm categories={[]} />);
    const footer = screen.getByRole('button', { name: 'Create Habit' }).closest('.sticky') as HTMLElement;
    const list = footer.className.split(/\s+/);
    // BottomNav is h-16 plus the home-indicator inset; bottom-0 would sit behind it.
    expect(list).toContain('bottom-[calc(4rem+env(safe-area-inset-bottom))]');
    expect(list).not.toContain('bottom-0');
  });
});
