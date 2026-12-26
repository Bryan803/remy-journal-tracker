import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarIntegrationManager } from '@/components/settings/CalendarIntegrationManager';

const actions = vi.hoisted(() => ({ load: vi.fn(), sync: vi.fn() }));
vi.mock('@/actions/calendar-integrations', () => ({
  disconnectCalendarConnection: vi.fn(),
  loadCalendarIntegrationSettings: actions.load,
  syncCalendarConnection: actions.sync,
  updateExternalCalendar: vi.fn(),
}));

const connection = {
  id: 'con', user_id: 'u1', provider: 'google' as const, provider_account_id: 'p', account_email: 'me@example.com', account_name: null,
  token_expires_at: null, scopes: [], status: 'active' as const, last_sync_at: null, last_error: null, created_at: '', updated_at: '',
};
const calendar = (id: string, name: string) => ({
  id, user_id: 'u1', connection_id: 'con', provider_calendar_id: id, name, color_token: 'sage' as const, provider_color: null,
  calendar_timezone: null, is_visible: true, is_private: false, is_primary: false, is_read_only: true, created_at: '', updated_at: '',
});

describe('CalendarIntegrationManager', () => {
  it('lists the calendars found by a refresh', async () => {
    const configuredProviders = { google: true, microsoft: false };
    actions.sync.mockResolvedValue({ data: { calendars: 1, visibleCalendars: 1, lastSyncAt: '2026-12-25T08:00:00Z' }, error: null });
    actions.load.mockResolvedValue({ configuredProviders, connections: [connection], calendars: [calendar('new', 'Holidays')] });
    render(<CalendarIntegrationManager initialSettings={{ configuredProviders, connections: [connection], calendars: [calendar('old', 'Retired')] }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));

    expect(await screen.findByText('Holidays')).toBeInTheDocument();
    expect(screen.queryByText('Retired')).not.toBeInTheDocument();
  });

  it('shows actionable server setup without a fake connect control', () => {
    render(<CalendarIntegrationManager initialSettings={{ configuredProviders: { google: false, microsoft: false }, connections: [], calendars: [] }} />);
    expect(screen.getAllByText('Setup required')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: /Connect Google Calendar/ })).not.toBeInTheDocument();
    expect(screen.getByText(/GOOGLE_CALENDAR_CLIENT_ID/)).toBeInTheDocument();
  });

  it('uses OAuth route links when providers are configured', () => {
    render(<CalendarIntegrationManager initialSettings={{ configuredProviders: { google: true, microsoft: true }, connections: [], calendars: [] }} />);
    expect(screen.getByRole('link', { name: 'Connect Google Calendar' })).toHaveAttribute('href', '/api/calendar-integrations/google/authorize');
    expect(screen.getByRole('link', { name: 'Connect Microsoft Outlook' })).toHaveAttribute('href', '/api/calendar-integrations/microsoft/authorize');
  });
});
