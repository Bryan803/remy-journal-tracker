// send-reminders — cron-triggered (pg_cron, every minute). Service-role job, does its own auth.
// Expands each subscribed user's Planner events + habit/task blocks, collects reminders whose fire
// time fell in the catch-up window, claims each in reminder_deliveries (dedupe), then sends Web Push.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import {
  addCalendarDays,
  collectDuePlannerReminders,
  dateKeyFromTimestamp,
  expandBlockOccurrences,
  expandEventOccurrences,
  type EdgeHabit,
} from '../_shared/reminders.ts';

// ponytail: 5-min catch-up window so a skipped/late cron tick still delivers; the
// reminder_deliveries unique key makes re-scanning the same window idempotent.
const CATCH_UP_MINUTES = 5;
const DELIVERY_RETENTION_DAYS = 14;
const PUSH_TTL_SECONDS = 15 * 60; // stale reminders expire rather than arriving hours late

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:reminders@remy.app';
  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate) return json({ error: 'Missing required secrets' }, 500);
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const supabase = createClient(supabaseUrl, serviceKey);
  const now = new Date();
  const previousTick = new Date(now.getTime() - CATCH_UP_MINUTES * 60_000);

  const { data: subs, error: subsError } = await supabase.from('push_subscriptions').select('user_id, endpoint, p256dh, auth');
  if (subsError) return json({ error: subsError.message }, 500);
  if (!subs?.length) return json({ sent: 0, users: 0 });

  const byUser = new Map<string, typeof subs>();
  for (const sub of subs) byUser.set(sub.user_id, [...(byUser.get(sub.user_id) ?? []), sub]);

  let sent = 0;
  const failures: { status?: number; body?: string }[] = [];

  for (const [userId, userSubs] of byUser) {
    try {
      const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
      const timeZone = profile?.timezone ?? 'UTC';
      const todayKey = dateKeyFromTimestamp(now.toISOString(), timeZone);
      // Offsets can reach up to a day ahead, so cover yesterday → +2 days.
      const rangeStart = addCalendarDays(todayKey, -1);
      const rangeEnd = addCalendarDays(todayKey, 2);

      // Private calendars/habits are excluded: notification titles show on the lock screen.
      const [calendars, events, eventExceptions, blocks, blockExceptions, habits] = await Promise.all([
        supabase.from('planner_calendars').select('id').eq('user_id', userId).eq('is_visible', true).eq('is_private', false),
        supabase.from('planner_events').select('id, calendar_id, title, is_all_day, start_date, start_time, recurrence, reminder_offsets')
          .eq('user_id', userId).lte('start_date', rangeEnd).or(`recurrence_until.is.null,recurrence_until.gte.${rangeStart}`),
        supabase.from('planner_event_exceptions').select('event_id, original_date, is_cancelled, moved_date, override_data').eq('user_id', userId),
        supabase.from('planner_blocks').select('id, source_type, task_id, habit_id, start_date, start_time, reminder_offsets, quota_weekdays')
          .eq('user_id', userId).eq('is_enabled', true).lte('start_date', rangeEnd),
        supabase.from('planner_block_exceptions').select('block_id, original_date, is_skipped, moved_date, start_time').eq('user_id', userId),
        supabase.from('habits').select('id, name, schedule_type, schedule_config, created_at').eq('user_id', userId).eq('is_active', true).eq('is_private', false),
      ]);
      const firstError = [calendars, events, eventExceptions, blocks, blockExceptions, habits].find((r) => r.error)?.error;
      if (firstError) throw new Error(firstError.message);

      const visibleCalendars = new Set((calendars.data ?? []).map((c) => c.id));
      const userEvents = (events.data ?? []).filter((e) => visibleCalendars.has(e.calendar_id));
      const userBlocks = blocks.data ?? [];
      const taskIds = userBlocks.filter((b) => b.task_id).map((b) => b.task_id as string);
      const taskNames = new Map<string, string>();
      if (taskIds.length) {
        const { data: tasks } = await supabase.from('day_tasks').select('id, name').in('id', taskIds);
        for (const task of tasks ?? []) taskNames.set(task.id, task.name);
      }
      const habitMap = new Map((habits.data ?? []).map((h) => [h.id, h as EdgeHabit]));

      const occurrences = [
        ...expandEventOccurrences(userEvents, eventExceptions.data ?? [], rangeStart, rangeEnd),
        ...expandBlockOccurrences(userBlocks, habitMap, taskNames, blockExceptions.data ?? [], rangeStart, rangeEnd, timeZone),
      ];
      const due = collectDuePlannerReminders(occurrences, timeZone, previousTick, now);

      for (const reminder of due) {
        // Claim first: the unique key means only one run can win, so concurrent ticks never double-send.
        const { data: claimed, error: claimError } = await supabase.from('reminder_deliveries')
          .upsert({ user_id: userId, occurrence_key: reminder.occurrenceKey, offset_minutes: reminder.offsetMinutes, fire_at: reminder.fireAtIso },
            { onConflict: 'user_id,occurrence_key,offset_minutes,fire_at', ignoreDuplicates: true })
          .select('id');
        if (claimError || !claimed?.length) continue;

        const whenLabel = reminder.offsetMinutes === 0 ? 'Starting now' : `In ${reminder.offsetMinutes} min`;
        const payload = JSON.stringify({
          title: reminder.title || 'Planner reminder',
          body: `${whenLabel} · ${reminder.startsAtLabel}`,
          url: reminder.href,
          tag: `${reminder.occurrenceKey}:${reminder.offsetMinutes}`,
        });

        for (const sub of userSubs) {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: PUSH_TTL_SECONDS, urgency: 'high' });
            sent += 1;
          } catch (error) {
            const { statusCode, body } = error as { statusCode?: number; body?: string };
            console.error('push failed', statusCode, body, sub.endpoint.slice(0, 40));
            failures.push({ status: statusCode, body });
            if (statusCode === 404 || statusCode === 410) {
              await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', sub.endpoint);
            }
          }
        }
      }
    } catch (error) {
      // One user's bad data must not stop everyone else's reminders.
      console.error('user failed', userId, (error as Error).message);
    }
  }

  const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_DAYS * 86_400_000).toISOString();
  await supabase.from('reminder_deliveries').delete().lt('fire_at', cutoff);

  return json({ sent, users: byUser.size, failures });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
