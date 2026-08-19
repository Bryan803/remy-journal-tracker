import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrivacySettings } from '@/components/settings/PrivacySettings';
import { setPrivacyPin } from '@/actions/privacy';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/actions/privacy', () => ({
  lockPrivate: vi.fn(),
  removePrivacyPin: vi.fn(),
  setPrivacyPin: vi.fn(),
  unlockPrivate: vi.fn(),
}));

describe('PrivacySettings', () => {
  beforeEach(() => {
    refresh.mockReset();
    vi.mocked(setPrivacyPin).mockReset();
    vi.mocked(setPrivacyPin).mockResolvedValue({ error: null });
  });

  it('requires first-time users to create a six-digit PIN', () => {
    render(<PrivacySettings hasPin={false} duration={15} />);
    const create = screen.getByRole('button', { name: 'Create PIN and unlock' });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New six-digit PIN'), { target: { value: '123456' } });
    expect(create).toBeEnabled();
  });

  it('replaces a forgotten PIN with a new one and refreshes the private view', async () => {
    render(<PrivacySettings hasPin duration={15} />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot PIN?' }));
    fireEvent.change(screen.getByLabelText('New six-digit PIN'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace PIN and unlock' }));
    await waitFor(() => expect(setPrivacyPin).toHaveBeenCalledWith('654321', 15));
    expect(refresh).toHaveBeenCalled();
  });
});
