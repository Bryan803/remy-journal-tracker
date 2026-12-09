import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updatePlannerAutoResolve } from '@/actions/preferences';
import { PlannerAutoResolveSetting } from '@/components/settings/PlannerAutoResolveSetting';

vi.mock('@/actions/preferences', () => ({ updatePlannerAutoResolve: vi.fn() }));

const name = 'Automatically move tasks and habits out of the way of events';

describe('PlannerAutoResolveSetting', () => {
  beforeEach(() => {
    vi.mocked(updatePlannerAutoResolve).mockReset();
    vi.mocked(updatePlannerAutoResolve).mockResolvedValue({ error: null });
  });

  it('is off by default with the off copy', () => {
    render(<PlannerAutoResolveSetting initialEnabled={false} />);
    expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Moves only that day’s block/)).toBeInTheDocument();
    expect(screen.queryByText(/tomorrow/)).not.toBeInTheDocument();
  });

  it('saves true when toggled on', async () => {
    render(<PlannerAutoResolveSetting initialEnabled={false} />);
    fireEvent.click(screen.getByRole('switch', { name }));
    expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(updatePlannerAutoResolve).toHaveBeenCalledWith(true));
    expect(screen.getByText('On. Moves are announced on the planner and can be undone.')).toBeInTheDocument();
  });

  it('reverts and shows an error when saving fails', async () => {
    vi.mocked(updatePlannerAutoResolve).mockResolvedValue({ error: new Error('Unable to update Planner settings.') });
    render(<PlannerAutoResolveSetting initialEnabled={false} />);
    fireEvent.click(screen.getByRole('switch', { name }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to update Planner settings.');
    expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'false');
  });

  it('is disabled and never saves when preferences failed to load', () => {
    render(<PlannerAutoResolveSetting initialEnabled={false} loadError />);
    const toggle = screen.getByRole('switch', { name });
    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    expect(updatePlannerAutoResolve).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
