import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SettingsPage from '@/app/settings/page';

vi.mock('@/actions/privacy', () => ({
  getPrivacySettings: async () => ({ data: { hasPin: false, duration: 15 } }),
}));

vi.mock('@/actions/preferences', () => ({
  getCalendarFailureThreshold: async () => ({ data: 65, error: null }),
  updateCalendarFailureThreshold: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

describe('SettingsPage', () => {
  it('links to Data Management', async () => {
    render(await SettingsPage());

    expect(screen.getByRole('link', { name: /data management/i })).toHaveAttribute(
      'href',
      '/settings/data'
    );
    expect(
      screen.getByRole('slider', { name: /calendar failure threshold/i })
    ).toHaveValue('65');
    expect(screen.getByRole('link', { name: /quote library/i })).toHaveAttribute('href', '/settings/quotes');
  });
});
