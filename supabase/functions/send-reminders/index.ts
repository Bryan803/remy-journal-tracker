// send-reminders — cron-triggered (pg_cron, ~1 min). Service-role job, does its own auth.
// Reads push subscriptions + planner events per user, computes due reminders in (previousTick, now],
// dedupes against reminder_deliveries, sends Web Push, prunes dead subscriptions + old deliveries.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import {
  addCalendarDays,
  collectDuePlannerReminders,
  expandEventOccurrences,
} from '../_shared/reminders.ts';

const CRON_INTERVAL_MINUTES = 1;
const DELIVERY_RETENTION_DAYS = 14;
const PUSH_TTL_SECONDS = 15 * 60; // stale reminders expire rather than arriving hours late

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')!;
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')!;
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:reminders@remy.app';

  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate) {
    return new Response(JSON.stringify({ error: 'Missing required secrets' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const supabase = createClient(supabaseUrl, serviceKey);
  const now = new Date();
  const previousTick = new Date(now.getTime() - CRON_INTERVAL_MINUTES * 60_000);

  // All subscriptions, grouped by user.
  const { data: subs, error: subsError } = await supabase
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth');
  if (subsError) return json({ error: subsError.message }, 500);
  if (!subs?.length) return json({ sent: 0, users: 0 });

  const byUser = new Map<string, typeof subs>();
  for (const sub of subs) byUser.set(sub.user_id, [...(byUser.get(sub.user_id) ?? []), sub]);

  // Small expansion window around the tick so start−offset boundaries are covered even for large
  // reminder offsets (e.g. 1 day ahead). Dates are calendar keys in the user's timezone.
  const windowDays = 2;
  let sent = 0;

  for (const [userId, userSubs] of byUser) {
    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
    const timeZone = profile?.timezone ?? 'UTC';

    // Derive the calendar-date window in the user's timezone.
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const todayKey = fmt.format(now);
    const rangeStart = addCalendarDays(todayKey, -1);
    const rangeEnd = addCalendarDays(todayKey, windowDays);

    const { data: events } = await supabase
      .from('planner_events')
      .select('id, title, is_all_day, start_date, start_time, duration_minutes, recurrence, recurrence_until, reminder_offsets')
      .eq('user_id', userId)
      .not('reminder_offsets', 'is', null);

    const occurrences = expandEventOccurrences(events ?? [], rangeStart, rangeEnd);
    const due = collectDuePlannerReminders(occurrences, timeZone, previousTick, now);
    if (!due.length) continue;

    for (const reminder of due) {
      // Dedupe: skip if already recorded.
      const { data: existing } = await supabase
        .from('reminder_deliveries')
        .select('id')
        .eq('user_id', userId)
        .eq('occurrence_key', reminder.occurrenceKey)
        .eq('offset_minutes', reminder.offsetMinutes)
        .eq('fire_at', reminder.fireAtIso)
        .maybeSingle();
      if (existing) continue;

      const payload = JSON.stringify({
        title: reminder.title || 'Planner reminder',
        body: reminder.startsAtLabel,
        url: reminder.href,
        tag: reminder.occurrenceKey,
      });

      for (const sub of userSubs) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: PUSH_TTL_SECONDS },
          );
          sent += 1;
        } catch (error) {
          const statusCode = (error as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', sub.endpoint);
          }
        }
      }

      await supabase.from('reminder_deliveries').insert({
        user_id: userId,
        occurrence_key: reminder.occurrenceKey,
        offset_minutes: reminder.offsetMinutes,
        fire_at: reminder.fireAtIso,
      });
    }
  }

  // Prune the dedupe ledger.
  const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_DAYS * 86_400_000).toISOString();
  await supabase.from('reminder_deliveries').delete().lt('fire_at', cutoff);

  return json({ sent, users: byUser.size });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
