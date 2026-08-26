import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarIntegrationManager } from '@/components/settings/CalendarIntegrationManager';

vi.mock('@/actions/calendar-integrations', () => ({
  disconnectCalendarConnection: vi.fn(),
  syncCalendarConnection: vi.fn(),
  updateExternalCalendar: vi.fn(),
}));

describe('CalendarIntegrationManager', () => {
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
