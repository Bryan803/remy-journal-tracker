import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lateness from '../../../../supabase/functions/_shared/lateness';
import * as nudgeSources from '../../../../supabase/functions/_shared/nudge-sources';
import * as reminders from '../../../../supabase/functions/_shared/reminders';
import { fakeSupabase, type Row } from './fake-supabase';

const send = vi.fn();
let client: ReturnType<typeof fakeSupabase>;
let handler: () => Promise<Response>;

// The function is Deno-only (jsr:/npm: imports), so it is transpiled and given its imports here.
const { outputText } = ts.transpileModule(readFileSync('supabase/functions/send-reminders/index.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});
const modules: Record<string, unknown> = {
  'jsr:@supabase/supabase-js@2': { createClient: () => client },
  'npm:web-push@3.6.7': { __esModule: true, default: { setVapidDetails: () => {}, sendNotification: send } },
  '../_shared/lateness.ts': lateness,
  '../_shared/nudge-sources.ts': nudgeSources,
  '../_shared/reminders.ts': reminders,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  send.mockReset();
  const deno = {
    env: { get: (name: string) => `test-${name}` },
    serve: (next: () => Promise<Response>) => { handler = next; },
  };
  new Function('require', 'exports', 'Deno', outputText)((name: string) => modules[name], {}, deno);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tick = async (iso = '2026-12-25T09:00:00Z') => {
  vi.setSystemTime(new Date(iso));
  return (await handler()).json();
};

const subscription = (endpoint: string) => ({ user_id: 'u1', endpoint, p256dh: 'k', auth: 'a' });
const event = (overrides: Row = {}): Row => ({
  id: 'e1', user_id: 'u1', calendar_id: 'c1', title: 'Standup', is_all_day: false, start_date: '2026-12-25',
  start_time: '09:00:00', recurrence: null, recurrence_until: null, reminder_offsets: [0], ...overrides,
});
const eventException = (overrides: Row = {}): Row => ({
  user_id: 'u1', event_id: 'e1', original_date: '2026-12-25', is_cancelled: false, moved_date: null, override_data: null, ...overrides,
});
const taskBlock = (overrides: Row = {}): Row => ({
  id: 'b1', user_id: 'u1', source_type: 'task', task_id: 't1', habit_id: null, start_date: '2026-12-25',
  start_time: '09:00:00', reminder_offsets: [0], quota_weekdays: [], is_enabled: true, ...overrides,
});
const blockException = (overrides: Row = {}): Row => ({
  user_id: 'u1', block_id: 'b1', original_date: '2026-12-25', is_skipped: false, moved_date: null, start_time: null, ...overrides,
});

function use(tables: Record<string, Row[]>) {
  client = fakeSupabase({
    push_subscriptions: [subscription('https://push.example/one')],
    planner_calendars: [{ id: 'c1', user_id: 'u1', is_visible: true, is_private: false }],
    ...tables,
  });
  return client;
}
const titles = () => send.mock.calls.map((call) => JSON.parse(call[1]).title);
const pushError = (statusCode?: number) => Object.assign(new Error('push failed'), { statusCode });

describe('send-reminders delivery', () => {
  it('combines an all-day on-day reminder with its late nudge and claims both once', async () => {
    use({
      habits: [{ id: 'h1', user_id: 'u1', name: 'Read', type: 'yes_no', tracker_mode: null, target_value: null, schedule_type: 'daily', schedule_config: {}, created_at: '2026-12-01T00:00Z', is_active: true, is_private: false }],
      planner_blocks: [taskBlock({ source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2026-12-01', start_time: '00:00', is_all_day: true, reminder_offsets: [-540] })],
      habit_completions: [{ habit_id: 'h1', completed_date: '2026-12-23', completed: true }],
    });
    await tick();
    await tick('2026-12-25T09:01Z');
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1]).body).toBe('Today · Late 1 day');
    expect(client.tables.reminder_deliveries.map(row => row.occurrence_key).sort()).toEqual(['habit:b1:2026-12-25', 'nudge:habit:h1:2026-12-25']);
  });

  it('keeps Today for a 23:59 all-day reminder delivered after midnight', async () => {
    use({ planner_events: [event({ is_all_day: true, start_time: null, reminder_offsets: [-1439] })] });
    await tick('2026-12-26T00:01Z');
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1]).body).toBe('Today · 2026-12-25 · All day');
  });

  it.each(['2026-03-08', '2026-11-01'])('scans and dedupes all-day clock reminders across DST on %s', async (dateKey) => {
    for (const offset of [-1439, -540, 0, 240, 1440]) {
      const block = taskBlock({ is_all_day: true, start_date: dateKey, start_time: '00:00', reminder_offsets: [offset] });
      use({
        profiles: [{ id: 'u1', timezone: 'America/New_York' }],
        planner_blocks: [block],
        day_tasks: [{ id: 't1', user_id: 'u1', name: 'Report', type: 'yes_no', target_value: null }],
      });
      send.mockClear();
      const fireAt = reminders.reminderFireTime(dateKey, null, true, offset, 'America/New_York');
      await tick(fireAt.toISOString());
      await tick(new Date(fireAt.getTime() + 60000).toISOString());
      expect(send, `${dateKey} ${offset}`).toHaveBeenCalledTimes(1);
      expect(JSON.parse(send.mock.calls[0][1]).body).toContain(offset > 0 ? 'Tomorrow' : 'Today');
    }
  });

  it.each([30, 0, -15])('task completed on an earlier date suppresses offset %s', async (offset) => {
    use({
      planner_blocks: [taskBlock({ reminder_offsets: [offset] })],
      day_tasks: [{ id: 't1', user_id: 'u1', name: 'Report', type: 'yes_no', target_value: null }],
      day_task_states: [{ task_id: 't1', user_id: 'u1', state_date: '2026-12-24', completed_at: '2026-12-24T09:00Z', updated_at: '2026-12-24T09:00Z' }],
    });
    await tick(new Date(Date.parse('2026-12-25T09:00Z') - offset * 60000).toISOString());
    expect(send).not.toHaveBeenCalled();
  });

  it('retries on the next tick when nothing was delivered because of a temporary error', async () => {
    use({ planner_events: [event()] });
    send.mockRejectedValueOnce(pushError(503));

    await tick();
    await tick('2026-12-25T09:01:00Z');
    await tick('2026-12-25T09:02:00Z');

    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never resends after one device received the reminder', async () => {
    use({
      push_subscriptions: [subscription('https://push.example/one'), subscription('https://push.example/two')],
      planner_events: [event()],
    });
    send.mockResolvedValueOnce({}).mockRejectedValueOnce(pushError(503));

    await tick();
    await tick('2026-12-25T09:01:00Z');

    expect(send).toHaveBeenCalledTimes(2);
  });

  it('keeps the claim after a permanent rejection', async () => {
    use({ planner_events: [event()] });
    send.mockRejectedValue(pushError(400));

    await tick();
    await tick('2026-12-25T09:01:00Z');

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('releases only the claims this run won', async () => {
    const earlier = {
      id: 'earlier', user_id: 'u1', occurrence_key: 'nudge:task:t1:2026-12-25', offset_minutes: 0, fire_at: '2026-12-25T00:00:00.000Z',
    };
    const client = use({
      planner_blocks: [taskBlock({ start_date: '2026-12-24' }), taskBlock({ id: 'b2' })],
      day_tasks: [{ id: 't1', user_id: 'u1', name: 'Report', type: 'yes_no', target_value: null }],
      reminder_deliveries: [{ ...earlier }],
    });
    send.mockRejectedValue(pushError(503));

    await tick();

    expect(client.tables.reminder_deliveries).toEqual([earlier]);
  });
});

describe('send-reminders loading', () => {
  it('keeps an old skipped one-off task block skipped', async () => {
    use({
      planner_blocks: [taskBlock({ start_date: '2026-09-01' })],
      planner_block_exceptions: [blockException({ original_date: '2026-09-01', is_skipped: true })],
      day_tasks: [{ id: 't1', user_id: 'u1', name: 'Skipped task', type: 'yes_no', target_value: null }],
    });

    await tick();

    expect(titles()).toEqual([]);
  });

  it('reminds for event occurrences moved into today from outside their series dates', async () => {
    use({
      planner_events: [
        event({ id: 'later', title: 'Moved earlier', start_date: '2026-12-30', recurrence: { frequency: 'DAILY' } }),
        event({
          id: 'ended', title: 'Moved later', start_date: '2026-12-01', recurrence: { frequency: 'DAILY', until: '2026-12-10' },
          recurrence_until: '2026-12-10',
        }),
      ],
      planner_event_exceptions: [
        eventException({ event_id: 'later', original_date: '2026-12-30', moved_date: '2026-12-25' }),
        eventException({ event_id: 'ended', original_date: '2026-12-10', moved_date: '2026-12-25' }),
      ],
    });

    await tick();

    expect(titles().sort()).toEqual(['Moved earlier', 'Moved later']);
  });

  it('reminds for a future block moved back to today', async () => {
    use({
      planner_blocks: [taskBlock({ start_date: '2026-12-30' })],
      planner_block_exceptions: [blockException({ original_date: '2026-12-30', moved_date: '2026-12-25' })],
      day_tasks: [{ id: 't1', user_id: 'u1', name: 'Report', type: 'yes_no', target_value: null }],
    });

    await tick();

    expect(titles()).toEqual(['Report']);
  });

  it('nudges every day about an undone session pulled forward from later', async () => {
    use({
      planner_blocks: [taskBlock({ start_date: '2026-12-30' })],
      planner_block_exceptions: [blockException({ original_date: '2026-12-30', moved_date: '2026-12-25' })],
      day_tasks: [{ id: 't1', user_id: 'u1', name: 'Report', type: 'yes_no', target_value: null }],
    });

    for (const day of [26, 27, 28]) await tick(`2026-12-${day}T09:00:00Z`);

    expect(titles()).toEqual(['Report', 'Report', 'Report']);
  });

  it.each([
    ['a private', { is_private: true }],
    ['an archived', { is_active: false }],
  ])('stays silent about a moved session of %s habit', async (_, state) => {
    use({
      habits: [{
        id: 'h1', user_id: 'u1', name: 'Therapy', type: 'yes_no', tracker_mode: null, target_value: null,
        schedule_type: 'daily', schedule_config: {}, created_at: '2026-12-01T00:00:00Z', is_active: true, is_private: false, ...state,
      }],
      planner_blocks: [taskBlock({ source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2026-12-01' })],
      planner_block_exceptions: [blockException({ original_date: '2026-12-30', moved_date: '2026-12-25' })],
    });

    await tick();

    expect(titles()).toEqual([]);
  });

  it('honours a cancellation beyond the first 1000 event exceptions', async () => {
    const old = Array.from({ length: 1000 }, (_, index) => eventException({ event_id: `a${String(index).padStart(4, '0')}` }));
    use({
      planner_events: [event({ id: 'z' })],
      planner_event_exceptions: [...old, eventException({ event_id: 'z', is_cancelled: true })],
    });

    await tick();

    expect(titles()).toEqual([]);
  });

  it('reads events beyond the first 1000', async () => {
    const quiet = Array.from({ length: 1000 }, (_, index) => event({ id: `a${String(index).padStart(4, '0')}`, reminder_offsets: [] }));
    use({ planner_events: [...quiet, event({ id: 'z', title: 'Last one' })] });

    await tick();

    expect(titles()).toEqual(['Last one']);
  });
});
