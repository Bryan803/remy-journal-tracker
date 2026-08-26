import { describe, expect, it } from 'vitest';
import { mapGoogleEvent, mapMicrosoftEvent } from '@/lib/planner/integrations/providers';

describe('external calendar provider mapping', () => {
  it('maps Google all-day exclusive end dates and private metadata', () => {
    expect(mapGoogleEvent({
      id: 'google-event', summary: 'Retreat', visibility: 'private', htmlLink: 'https://calendar.google.com/event',
      start: { date: '2026-08-25' }, end: { date: '2026-08-28' }, updated: '2026-08-20T04:00:00Z',
    })).toEqual([expect.objectContaining({
      providerEventId: 'google-event', isAllDay: true, startDate: '2026-08-25', endDate: '2026-08-27', isPrivate: true,
    })]);
  });

  it('maps Microsoft UTC calendar-view occurrences and skips cancellations', () => {
    expect(mapMicrosoftEvent({ id: 'cancelled', isCancelled: true, start: { dateTime: '2026-08-25T08:00:00' }, end: { dateTime: '2026-08-25T09:00:00' } })).toEqual([]);
    expect(mapMicrosoftEvent({
      id: 'outlook-event', subject: 'Design review', sensitivity: 'normal',
      start: { dateTime: '2026-08-25T08:00:00' }, end: { dateTime: '2026-08-25T09:30:00' },
      location: { displayName: 'Studio' }, webLink: 'https://outlook.office.com/calendar/item',
    })).toEqual([expect.objectContaining({
      providerEventId: 'outlook-event', isAllDay: false,
      startAt: '2026-08-25T08:00:00.000Z', endAt: '2026-08-25T09:30:00.000Z', location: 'Studio', isPrivate: false,
    })]);
  });
});
