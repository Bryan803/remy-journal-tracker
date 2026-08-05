import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateCalendarFailureThreshold } from '@/actions/preferences';
import { CalendarThresholdSetting } from '@/components/settings/CalendarThresholdSetting';

vi.mock('@/actions/preferences', () => ({
  updateCalendarFailureThreshold: vi.fn(),
}));

describe('CalendarThresholdSetting', () => {
  beforeEach(() => {
    vi.mocked(updateCalendarFailureThreshold).mockResolvedValue({ error: null });
  });

  it('shows the saved threshold and explains the calendar behavior', () => {
    render(<CalendarThresholdSetting initialThreshold={65} />);

    expect(screen.getByRole('slider')).toHaveValue('65');
    expect(screen.getByText(/past days below 65% appear red/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save threshold/i })).toBeDisabled();
  });

  it('saves a keyboard-accessible slider value', async () => {
    render(<CalendarThresholdSetting initialThreshold={65} />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: /save threshold/i }));

    await waitFor(() => {
      expect(updateCalendarFailureThreshold).toHaveBeenCalledWith(75);
    });
    expect(await screen.findByText(/calendar threshold saved/i)).toBeInTheDocument();
  });
});
