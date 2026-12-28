// send-reminders — cron-triggered (pg_cron, every minute). Service-role job, does its own auth.
// Expands each subscribed user's Planner events + habit/task blocks, collects reminders whose fire
// time fell in the catch-up window plus one daily "Late N days" nudge per undone item (merged with that item's
// at-start or all-day on-the-day reminder in the same tick; block reminders and nudges skip break days), claims each in
// reminder_deliveries (dedupe), then sends Web Push; a claim is released only if a temporary error stopped every send. Pure logic lives in ../_shared (unit-tested).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { formatLateBody } from '../_shared/lateness.ts';
import {
  buildNudgeCandidates,
  expandBlockOccurrencesWithDone,
  NUDGE_LOOKBACK_DAYS,
  type NudgeHabit,
  type NudgeSourceInput,
} from '../_shared/nudge-sources.ts';
import {
  addCalendarDays,
  breakDaySet,
  collectDueNudges,
  collectDuePlannerReminders,
  dateKeyFromTimestamp,
  expandEventOccurrences,
  formatReminderBody,
  formatStartingLateBody,
  mergeAtStartNudges,
  startOfCalendarWeek,
  reminderTtlSeconds,
} from '../_shared/reminders.ts';

// shortcut: 5-min catch-up window so a skipped/late cron tick still delivers; the
// reminder_deliveries unique key makes re-scanning the same window idempotent.
const CATCH_UP_MINUTES = 5;
const DELIVERY_RETENTION_DAYS = 14;
const NUDGE_TTL_SECONDS = 15 * 60;
// PostgREST caps each response (Supabase default max_rows = 1000). Growing reads are paged so a missing
// completion or exception can never nudge or remind wrongly. Keep this equal to the project's max_rows.
const PAGE_SIZE = 1000;
const EVENT_COLUMNS = 'id, calendar_id, title, is_all_day, start_date, start_time, recurrence, recurrence_until, reminder_offsets';
const BLOCK_COLUMNS = 'id, source_type, task_id, habit_id, start_date, start_time, reminder_offsets, quota_weekdays, is_all_day, is_one_off';
const BLOCK_EXCEPTION_COLUMNS = 'block_id, original_date, is_skipped, moved_date, start_time';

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
      // A failed profile read skips the user this tick rather than guessing UTC (wrong-time pushes);
      // a missing row or unset timezone keeps the long-standing UTC default.
      const { data: profile, error: profileError } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
      if (profileError) throw new Error(profileError.message);
      const timeZone = profile?.timezone ?? 'UTC';
      const todayKey = dateKeyFromTimestamp(now.toISOString(), timeZone);
      // Offsets can reach up to a day ahead, so cover yesterday → +2 days.
      const rangeStart = addCalendarDays(todayKey, -1);
      const rangeEnd = addCalendarDays(todayKey, 2);
      const quotaRangeEnd = addCalendarDays(startOfCalendarWeek(rangeEnd), 6);
      // Nudges read habit history back NUDGE_LOOKBACK_DAYS (60) days; older misses cap the count at 60.
      // Weekly quota habits are scored per Monday week, so history starts on that window's Monday.
      const historyStart = startOfCalendarWeek(addCalendarDays(todayKey, -NUDGE_LOOKBACK_DAYS));

      // Private calendars/habits are excluded: notification titles show on the lock screen.
      // Events, blocks and their exceptions are paged: a truncated skip/move list would remind or nudge wrongly.
      // Break days (B6/B7) are read like the profile: a failed read skips the user this tick (selectAll throws) rather
      // than nudging or reminding someone who is on a break.
      const [calendars, windowEvents, eventExceptions, habits, windowBlocks, historyExceptions, userBreaks] = await Promise.all([
        supabase.from('planner_calendars').select('id').eq('user_id', userId).eq('is_visible', true).eq('is_private', false),
        selectAll((from, to) => supabase.from('planner_events').select(EVENT_COLUMNS)
          .eq('user_id', userId).lte('start_date', rangeEnd).or(`recurrence_until.is.null,recurrence_until.gte.${rangeStart}`)
          .order('id').range(from, to)),
        selectAll((from, to) => supabase.from('planner_event_exceptions').select('event_id, original_date, is_cancelled, moved_date, override_data')
          .eq('user_id', userId).order('event_id').order('original_date').range(from, to)),
        supabase.from('habits').select('id, name, type, tracker_mode, target_value, schedule_type, schedule_config, created_at, allow_over_target')
          .eq('user_id', userId).eq('is_active', true).eq('is_private', false),
        selectAll((from, to) => supabase.from('planner_blocks').select(BLOCK_COLUMNS)
          .eq('user_id', userId).eq('is_enabled', true).lte('start_date', rangeEnd).order('id').range(from, to)),
        // Only exceptions that can touch the history window or the reminder range (both start on/after historyStart).
        selectAll((from, to) => supabase.from('planner_block_exceptions').select(BLOCK_EXCEPTION_COLUMNS)
          .eq('user_id', userId).or(`original_date.gte.${historyStart},moved_date.gte.${historyStart}`)
          .order('block_id').order('original_date').range(from, to)),
        selectAll<{ start_date: string; end_date: string }>((from, to) => supabase.from('user_breaks').select('start_date, end_date')
          .eq('user_id', userId).lte('start_date', quotaRangeEnd).gte('end_date', historyStart)
          .order('start_date').order('id').range(from, to)),
      ]);
      const firstError = [calendars, habits].find((r) => r.error)?.error;
      if (firstError) throw new Error(firstError.message);

      // An occurrence can be moved into the range from a series or block whose own dates lie outside it.
      const movedInParents = (rows: { id: string }[], exceptions: { parentId: string; moved_date: string | null }[], from: string) => {
        const loaded = new Set(rows.map((row) => row.id));
        return [...new Set(exceptions
          .filter((item) => item.moved_date && item.moved_date >= from && item.moved_date <= rangeEnd && !loaded.has(item.parentId))
          .map((item) => item.parentId))];
      };
      const events = [...windowEvents, ...await selectAllIn(
        movedInParents(windowEvents, eventExceptions.map((item) => ({ parentId: item.event_id, moved_date: item.moved_date })), rangeStart),
        (ids, from, to) => supabase.from('planner_events').select(EVENT_COLUMNS)
          .eq('user_id', userId).in('id', ids).order('id').range(from, to),
      )];
      // Blocks reach back over the whole history: an undone session pulled forward is nudged every day.
      const userBlocks = [...windowBlocks, ...await selectAllIn(
        movedInParents(windowBlocks, historyExceptions.map((item) => ({ parentId: item.block_id, moved_date: item.moved_date })), historyStart),
        (ids, from, to) => supabase.from('planner_blocks').select(BLOCK_COLUMNS)
          .eq('user_id', userId).eq('is_enabled', true).in('id', ids).order('id').range(from, to),
      )];
      // A one-off task block keeps its date forever, so its skip or move counts however old it is.
      const taskBlockIds = userBlocks.filter((b) => b.source_type === 'task').map((b) => b.id as string);
      const taskExceptions = await selectAllIn(taskBlockIds, (ids, from, to) => supabase.from('planner_block_exceptions')
        .select(BLOCK_EXCEPTION_COLUMNS).eq('user_id', userId).in('block_id', ids)
        .order('block_id').order('original_date').range(from, to));
      const oneOff = new Set(taskBlockIds);
      const blockExceptions = [...historyExceptions.filter((item) => !oneOff.has(item.block_id)), ...taskExceptions];

      const breakDays = breakDaySet(userBreaks, historyStart, quotaRangeEnd);
      const visibleCalendars = new Set((calendars.data ?? []).map((c) => c.id));
      const userEvents = events.filter((e) => visibleCalendars.has(e.calendar_id));
      const habitMap = new Map((habits.data ?? []).map((h) => [h.id, h as NudgeHabit]));
      const taskIds = [...new Set(userBlocks.flatMap((b) => (b.task_id ? [b.task_id as string] : [])))];
      // Only linked non-private habits: a private habit's history is never read.
      const habitIds = [...new Set(userBlocks.flatMap((b) => (b.habit_id && habitMap.has(b.habit_id) ? [b.habit_id as string] : [])))];

      // Done state reads dated rows only (never the legacy day_tasks.completed_* copies). If these reads fail, the
      // user still gets event and before/at-start block reminders; after-start block reminders and nudges are
      // skipped this tick (historyLoaded: false) instead of guessing done/undone.
      // Cost note: day_task_states is every state <= today for the linked tasks (one row per task per edited date),
      // bounded only by the 100-id chunks and paging.
      let history: Pick<NudgeSourceInput, 'tasks' | 'taskStates' | 'habitCompletions' | 'historyLoaded'>;
      try {
        const [tasks, taskStates, habitCompletions] = await Promise.all([
          selectAllIn(taskIds, (ids, from, to) => supabase.from('day_tasks').select('id, name, type, target_value')
            .eq('user_id', userId).in('id', ids).order('id').range(from, to)),
          selectAllIn(taskIds, (ids, from, to) => supabase.from('day_task_states')
            .select('task_id, state_date, current_value, completed_time, completed_at, updated_at')
            .eq('user_id', userId).in('task_id', ids).lte('state_date', todayKey)
            .order('task_id').order('state_date').range(from, to)),
          selectAllIn(habitIds, (ids, from, to) => supabase.from('habit_completions')
            .select('habit_id, completed_date, completed, value, completed_time, tracker_response, input_text, input_image_url')
            .in('habit_id', ids).gte('completed_date', historyStart).lte('completed_date', todayKey)
            .order('habit_id').order('completed_date').range(from, to)),
        ]);
        history = { tasks, taskStates, habitCompletions, historyLoaded: true };
      } catch (error) {
        console.error('history read failed', userId, (error as Error).message);
        history = { tasks: [], taskStates: [], habitCompletions: [], historyLoaded: false };
      }

      const sources: NudgeSourceInput = { blocks: userBlocks, blockExceptions, habits: habitMap, ...history, todayKey, timeZone, breakDays };

      type Claim = { occurrenceKey: string; offsetMinutes: number; fireAtIso: string };
      // Claims every key of one push in ONE upsert statement (sorted for a fixed lock order). Postgres makes an
      // overlapping run wait on this run's uncommitted unique rows and then return 0 rows, so two runs can never both
      // win part of a combined push. Returns the newly claimed ids (a key left by an earlier send still lets a
      // not-yet-sent key through, so it sends once, never twice and never zero). A failed statement claims nothing.
      const claimAll = async (claims: Claim[]) => {
        const rows = [...claims]
          .sort((a, b) => a.occurrenceKey.localeCompare(b.occurrenceKey) || a.offsetMinutes - b.offsetMinutes)
          .map((claim) => ({ user_id: userId, occurrence_key: claim.occurrenceKey, offset_minutes: claim.offsetMinutes, fire_at: claim.fireAtIso }));
        const { data: claimed, error: claimError } = await supabase.from('reminder_deliveries')
          .upsert(rows, { onConflict: 'user_id,occurrence_key,offset_minutes,fire_at', ignoreDuplicates: true })
          .select('id');
        return claimError ? [] : (claimed ?? []).map((row) => row.id as string);
      };

      // Claim every key first (all of them, so a combined push also blocks its separate twins), then send once
      // if any claim was won.
      // shortcut: claims are per user, so one failed device is not retried once another received the push, and a run
      // that dies before sending keeps its claim; track delivery per subscription if that happens in practice.
      const deliver = async (
        claims: Claim[],
        message: (sendNow: Date) => { title: string; body: string; url: string; tag: string; ttl: number },
      ) => {
        const won = await claimAll(claims);
        if (!won.length) return;

        // Body and TTL are computed at send time (after the claim) so a late tick never says "In N min".
        const { ttl, ...notification } = message(new Date());
        const payload = JSON.stringify(notification);
        let delivered = 0;
        let temporary = false;
        for (const sub of userSubs) {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: ttl, urgency: 'high' });
            sent += 1;
            delivered += 1;
          } catch (error) {
            const { statusCode, body } = error as { statusCode?: number; body?: string };
            console.error('push failed', statusCode, body, sub.endpoint.slice(0, 40));
            failures.push({ status: statusCode, body });
            temporary ||= !statusCode || statusCode === 408 || statusCode === 429 || statusCode >= 500;
            if (statusCode === 404 || statusCode === 410) {
              await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', sub.endpoint);
            }
          }
        }
        // Nobody got it and it may work in a minute: free this run's claims so the next tick retries.
        if (!delivered && temporary) {
          const { error } = await supabase.from('reminder_deliveries').delete().eq('user_id', userId).in('id', won);
          if (error) console.error('claim release failed', userId, error.message);
        }
      };

      const occurrences = [
        ...expandEventOccurrences(userEvents, eventExceptions, rangeStart, rangeEnd),
        // Done blocks stay quiet; unknown history drops timed after-start offsets only.
        ...expandBlockOccurrencesWithDone(sources, rangeStart, rangeEnd),
      ];
      // One nudge per item per local day (key nudge:<habit|task>:<id>:<todayKey>). The claim's fire_at is fixed per
      // local date and independent of time zone, so re-timing a block or changing the profile time zone the same day
      // cannot claim a second nudge.
      const nudgeDayIso = `${todayKey}T00:00:00.000Z`;
      // A timed at-start or all-day on-the-day reminder and its nudge become one push, claimed under both keys.
      // Task/habit reminders use the occurrence's break date; nudges use today. Events still fire.
      const pushes = mergeAtStartNudges(
        collectDuePlannerReminders(occurrences, timeZone, previousTick, now, breakDays),
        collectDueNudges(buildNudgeCandidates(sources), timeZone, previousTick, now, breakDays),
        todayKey,
        timeZone,
      );

      for (const { reminder, nudge } of pushes.combined) {
        const startsAt = new Date(reminder.startsAtIso);
        await deliver([reminder, { ...nudge, fireAtIso: nudgeDayIso }], (sendNow) => ({
          title: nudge.title || reminder.title || 'Planner reminder',
          body: formatStartingLateBody(startsAt, sendNow, timeZone, nudge.daysLate, reminder.isAllDay, reminder.allDayDates),
          url: reminder.href,
          tag: `${reminder.occurrenceKey}:${reminder.offsetMinutes}`,
          ttl: reminderTtlSeconds(startsAt, sendNow, reminder.offsetMinutes),
        }));
      }

      for (const reminder of pushes.reminders) {
        const startsAt = new Date(reminder.startsAtIso);
        await deliver([reminder], (sendNow) => ({
          title: reminder.title || 'Planner reminder',
          body: `${formatReminderBody(startsAt, sendNow, timeZone, reminder.isAllDay, reminder.allDayDates)} · ${reminder.startsAtLabel}`,
          url: reminder.href,
          tag: `${reminder.occurrenceKey}:${reminder.offsetMinutes}`,
          ttl: reminderTtlSeconds(startsAt, sendNow, reminder.offsetMinutes),
        }));
      }

      for (const nudge of pushes.nudges) {
        await deliver([{ ...nudge, fireAtIso: nudgeDayIso }], () => ({
          title: nudge.title || 'Planner reminder',
          body: `${formatLateBody(nudge.daysLate)} · ${nudge.title}`,
          url: nudge.href,
          tag: nudge.occurrenceKey,
          ttl: NUDGE_TTL_SECONDS,
        }));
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

// .in() lists are chunked so a long id list never exceeds gateway URL limits (414).
const IN_CHUNK_SIZE = 100;

/** selectAll over 100-id chunks of an .in() list; [] for no ids. */
async function selectAllIn<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 0; start < ids.length; start += IN_CHUNK_SIZE) {
    const chunk = ids.slice(start, start + IN_CHUNK_SIZE);
    rows.push(...await selectAll<T>((from, to) => page(chunk, from, to)));
  }
  return rows;
}

/** Reads every page of a bounded query; throws on error so the user is skipped rather than judged on partial data. */
async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
