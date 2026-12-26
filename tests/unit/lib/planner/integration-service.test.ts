import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncCalendarConnectionData } from '@/lib/planner/integrations/service';
import { fakeSupabase, type Row } from './fake-supabase';

const provider = vi.hoisted(() => ({ events: vi.fn() }));
vi.mock('@/lib/planner/integrations/crypto', () => ({
  decryptCalendarToken: (value: string) => value,
  encryptCalendarToken: (value: string) => value,
}));
vi.mock('@/lib/planner/integrations/providers', () => ({
  fetchProviderCalendars: async () => [{ providerCalendarId: 'primary', name: 'Work', providerColor: null, timeZone: 'UTC', isVisible: true, isPrimary: true }],
  fetchProviderEvents: provider.events,
  providerCalendarColor: () => 'sage',
  refreshProviderToken: vi.fn(),
}));

const incoming = (id: string, title: string) => ({
  providerEventId: id, title, isAllDay: false, startAt: '2026-12-25T09:00:00.000Z', endAt: '2026-12-25T10:00:00.000Z',
  startDate: null, endDate: null, location: null, notes: null, webUrl: null, isPrivate: false, providerUpdatedAt: null,
});
const stored = (id: string, overrides: Row = {}): Row => ({
  id: `row-${id}`, user_id: 'u1', external_calendar_id: 'cal', provider_event_id: id, title: id, is_all_day: false,
  start_at: '2026-12-25T09:00:00.000Z', end_at: '2026-12-25T10:00:00.000Z', start_date: null, end_date: null, ...overrides,
});

function setup(events: Row[]) {
  return fakeSupabase({
    planner_external_connections: [{ id: 'con', user_id: 'u1', provider: 'google', access_token_ciphertext: 'token', token_expires_at: null }],
    planner_external_calendars: [{ id: 'cal', user_id: 'u1', connection_id: 'con', provider_calendar_id: 'primary', is_visible: true }],
    profiles: [{ id: 'u1', timezone: 'UTC' }],
    planner_external_events: events,
  });
}
const titles = (client: ReturnType<typeof setup>) => client.tables.planner_external_events.map((row) => row.title).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-25T08:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); });

describe('syncCalendarConnectionData', () => {
  it('keeps the imported events when saving the fresh ones fails', async () => {
    const client = setup([stored('kept'), stored('gone')]);
    client.failures.push({ table: 'planner_external_events', operation: 'upsert' });
    provider.events.mockResolvedValue([incoming('kept', 'kept, renamed')]);

    await expect(syncCalendarConnectionData(client, 'u1', 'con')).rejects.toBeTruthy();

    expect(titles(client)).toEqual(['gone', 'kept']);
  });

  it('removes only the stale events of the synced range', async () => {
    const gone = Array.from({ length: 1200 }, (_, index) => stored(`gone-${index}`));
    const client = setup([
      ...gone,
      stored('kept'),
      stored('gone-all-day', { is_all_day: true, start_at: null, end_at: null, start_date: '2026-12-26', end_date: '2026-12-26' }),
      stored('old', { start_at: '2026-01-05T09:00:00.000Z', end_at: '2026-01-05T10:00:00.000Z' }),
    ]);
    provider.events.mockResolvedValue([incoming('kept', 'kept, renamed'), incoming('fresh', 'fresh')]);

    await syncCalendarConnectionData(client, 'u1', 'con');

    expect(titles(client)).toEqual(['fresh', 'kept, renamed', 'old']);
  });
});
