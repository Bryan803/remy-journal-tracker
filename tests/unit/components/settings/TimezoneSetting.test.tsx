import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateTimeZone } from '@/actions/preferences';
import { TimezoneSetting } from '@/components/settings/TimezoneSetting';

const refresh = vi.fn();

vi.mock('@/actions/preferences', () => ({ updateTimeZone: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

describe('TimezoneSetting', () => {
  beforeEach(() => {
    vi.mocked(updateTimeZone).mockResolvedValue({ error: null });
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US', calendar: 'gregory', numberingSystem: 'latn', timeZone: 'Asia/Jakarta',
    });
  });

  it('detects a browser time zone for legacy UTC profiles and prompts for backfill', async () => {
    render(<TimezoneSetting initialTimeZone="UTC" />);

    expect(await screen.findByRole('combobox', { name: /time zone/i })).toHaveTextContent('Asia/Jakarta');
    expect(screen.getByText(/profile still uses UTC/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save time zone/i })).toBeEnabled();
  });

  it('saves the selected time zone and refreshes server-rendered dates', async () => {
    render(<TimezoneSetting initialTimeZone="Europe/London" />);
    expect(screen.getByRole('combobox', { name: /time zone/i })).toHaveTextContent('Europe/London');
    fireEvent.click(screen.getByRole('combobox', { name: /time zone/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Asia/Jakarta' }));
    fireEvent.click(screen.getByRole('button', { name: /save time zone/i }));

    await waitFor(() => expect(updateTimeZone).toHaveBeenCalledWith('Asia/Jakarta'));
    expect(await screen.findByText(/time zone saved/i)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });
});
