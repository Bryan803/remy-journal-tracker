import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SettingsPage from '@/app/settings/page';

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: 'user-1' } } }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === 'privacy_settings'
              ? { pin_hash: null, unlock_duration_minutes: 15 }
              : { calendar_failure_threshold: 65, timezone: 'Asia/Jakarta' },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock('@/actions/preferences', () => ({
  getCalendarFailureThreshold: async () => ({ data: 65, error: null }),
  updateCalendarFailureThreshold: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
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
    expect(screen.getByRole('link', { name: /breaks/i })).toHaveAttribute('href', '/settings/breaks');
    expect(screen.getByRole('combobox', { name: /time zone/i })).toHaveTextContent('Asia/Jakarta');
  });
});
