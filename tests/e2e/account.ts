import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// Direct access to the dedicated E2E account, for backdated fixtures and cleanup.

export function dayKey(offset = 0) {
  const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export async function openAccount(request: APIRequestContext) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const login = await request.post(`${url}/auth/v1/token?grant_type=password`, {
    data: { email: process.env.E2E_TEST_USER_EMAIL, password: process.env.E2E_TEST_USER_PASSWORD },
    headers: { apikey: anonKey },
  });
  expect(login.ok(), 'E2E login failed').toBe(true);
  const session = await login.json();
  const userId: string = session.user.id;
  const headers = { apikey: anonKey, Authorization: `Bearer ${session.access_token}`, Prefer: 'return=representation' };

  async function rows(method: 'get' | 'post' | 'delete', path: string, data?: object) {
    const response = await request[method](`${url}/rest/v1/${path}`, { headers, data });
    expect(response.ok(), `${method} ${path.split('?')[0]}: ${await response.text()}`).toBe(true);
    return response.json() as Promise<Array<Record<string, string>>>;
  }

  return {
    /** A yes/no habit created `age` days ago, so past days can be ticked. */
    async habit(name: string, schedule: { type?: string; config?: object; age?: number } = {}) {
      const [row] = await rows('post', 'habits', {
        user_id: userId,
        name,
        type: 'yes_no',
        schedule_type: schedule.type ?? 'daily',
        schedule_config: schedule.config ?? {},
        created_at: `${dayKey(-(schedule.age ?? 20))}T00:00:00.000Z`,
      });
      return row.id;
    },
    block(habitId: string, date: string, startTime: string, oneOff = false) {
      return rows('post', 'planner_blocks', {
        user_id: userId,
        source_type: 'habit',
        habit_id: habitId,
        start_date: date,
        start_time: startTime,
        duration_minutes: 60,
        reminder_offsets: [],
        quota_weekdays: [],
        is_enabled: true,
        is_one_off: oneOff,
      });
    },
    complete: (habitId: string, date: string) =>
      rows('post', 'habit_completions', { habit_id: habitId, completed_date: date, completed: true }),
    /** Skips, retimes or moves one day of a repeating block. */
    changeDay: (blockId: string, date: string, change: { is_skipped?: boolean; start_time?: string; moved_date?: string }) =>
      rows('post', 'planner_block_exceptions', { user_id: userId, block_id: blockId, original_date: date, ...change }),
    changedDays: (blockId: string) => rows('get', `planner_block_exceptions?select=*&block_id=eq.${blockId}`),
    blockRow: async (blockId: string) => (await rows('get', `planner_blocks?select=*&id=eq.${blockId}`))[0],
    addBreak: (start: string, end: string) =>
      rows('post', 'user_breaks', { user_id: userId, start_date: start, end_date: end, label: null }),
    breaksBetween: (start: string, end: string) =>
      rows('get', `user_breaks?select=*&start_date=lte.${end}&end_date=gte.${start}&order=start_date`),
    /** Only call for a range that had no break before the test made its own. */
    removeBreaks: (start: string, end: string) =>
      rows('delete', `user_breaks?start_date=lte.${end}&end_date=gte.${start}`),
    /** Completions and planner blocks go with their habit. */
    async removeByPrefix(prefix: string) {
      const like = encodeURIComponent(`${prefix}*`);
      for (const table of ['habits', 'day_tasks', 'tasks', 'task_history']) {
        await rows('delete', `${table}?name=like.${like}`);
      }
    },
    leftovers: async (prefix: string) => {
      const like = encodeURIComponent(`${prefix}*`);
      const found = await Promise.all(
        ['habits', 'day_tasks', 'tasks', 'task_history'].map((table) => rows('get', `${table}?select=id&name=like.${like}`))
      );
      return found.flat().length;
    },
  };
}

export async function serverAction(page: Page, trigger: () => Promise<void>) {
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && Boolean(response.request().headers()['next-action'])
  );
  await trigger();
  expect((await responsePromise).ok(), 'server action failed').toBe(true);
}

export const visible = (locator: Locator) => locator.locator('visible=true');
