import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updatePlannerWorkingHours } from '@/actions/preferences';
import { PlannerWorkingHoursSetting } from '@/components/settings/PlannerWorkingHoursSetting';

vi.mock('@/actions/preferences', () => ({ updatePlannerWorkingHours: vi.fn() }));

describe('PlannerWorkingHoursSetting', () => {
  beforeEach(() => {
    vi.mocked(updatePlannerWorkingHours).mockReset();
    vi.mocked(updatePlannerWorkingHours).mockResolvedValue({ error: null });
  });

  it('loads the default window in 5-minute steps', () => {
    render(<PlannerWorkingHoursSetting initialStart="07:00" initialEnd="22:00" />);

    const start = screen.getByLabelText('Start');
    const end = screen.getByLabelText('End');
    expect(start).toHaveValue('07:00');
    expect(end).toHaveValue('22:00');
    expect(start).toHaveAttribute('step', '300');
    expect(end).toHaveAttribute('step', '300');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /reset to 07:00–22:00/i })).toBeDisabled();
  });

  it('shows an inline error without calling the server when end is not after start', () => {
    render(<PlannerWorkingHoursSetting initialStart="07:00" initialEnd="22:00" />);
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '07:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const end = screen.getByLabelText('End');
    const error = screen.getByText('End must be after start.');
    expect(end).toHaveAttribute('aria-invalid', 'true');
    expect(end.getAttribute('aria-describedby')).toContain(error.id);
    expect(end).toHaveFocus();
    expect(updatePlannerWorkingHours).not.toHaveBeenCalled();
  });

  it('saves valid times and shows the saved state', async () => {
    render(<PlannerWorkingHoursSetting initialStart="07:00" initialEnd="22:00" />);
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '08:30' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '18:15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updatePlannerWorkingHours).toHaveBeenCalledWith('08:30', '18:15'));
    expect(await screen.findByRole('status')).toHaveTextContent('Working hours saved.');
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('End'), { target: { value: '18:20' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('keeps the values and shows the server error inline', async () => {
    vi.mocked(updatePlannerWorkingHours).mockResolvedValue({ error: new Error('Unable to update working hours.') });
    render(<PlannerWorkingHoursSetting initialStart="07:00" initialEnd="22:00" />);
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to update working hours.');
    expect(screen.getByLabelText('Start')).toHaveValue('09:00');
    expect(screen.getByLabelText('End')).toHaveValue('22:00');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('does not offer placeholder defaults as saved hours when loading failed', () => {
    render(<PlannerWorkingHoursSetting initialStart="07:00" initialEnd="22:00" loadError />);

    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t load your working hours/i);
    expect(screen.getByLabelText('Start')).toBeDisabled();
    expect(screen.getByLabelText('End')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /reset to 07:00–22:00/i })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('Start').closest('form') as HTMLFormElement);
    expect(updatePlannerWorkingHours).not.toHaveBeenCalled();
  });

  it('resets the draft to the default window', () => {
    render(<PlannerWorkingHoursSetting initialStart="09:00" initialEnd="17:00" />);
    fireEvent.click(screen.getByRole('button', { name: /reset to 07:00–22:00/i }));

    expect(screen.getByLabelText('Start')).toHaveValue('07:00');
    expect(screen.getByLabelText('End')).toHaveValue('22:00');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
