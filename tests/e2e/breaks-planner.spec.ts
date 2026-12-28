import { expect, test, type Page } from '@playwright/test';
import { dayKey, openAccount, serverAction, visible } from './account';

// Breaks on Home and the task history rows. Every name starts with `e2e-`.

const prefix = `e2e-bp-${Date.now()}`;
const range = [dayKey(-19), dayKey(-8)] as const;

const selectedCell = (page: Page) =>
  visible(page.getByTestId('habit-calendar')).getByRole('gridcell', { selected: true });
/** Monday of last week plus `offset` days, so the whole week is in the past. */
const lastWeek = (offset: number) => dayKey(-((new Date(`${dayKey()}T00:00:00Z`).getUTCDay() + 6) % 7) - 7 + offset);
const breakButton = (page: Page, name: string) => visible(page.getByRole('button', { name, exact: true }));
const habitsList = (page: Page) => visible(page.getByTestId('today-habits'));

test.describe('Breaks and history', () => {
  // Set once the range is known to be free, so cleanup never removes a break that was already there.
  let ownsRange = false;

  test.beforeEach(async ({ request }) => {
    const account = await openAccount(request);
    expect(await account.breaksBetween(...range), 'the E2E account has breaks these tests would merge with').toEqual([]);
    ownsRange = true;
  });

  test.afterEach(async ({ request }) => {
    const account = await openAccount(request);
    if (ownsRange) await account.removeBreaks(...range);
    await account.removeByPrefix(prefix);
    expect(await account.leftovers(prefix)).toBe(0);
    ownsRange = false;
  });

  test('marks a past day as a break, undoes it, and counts a tick on it', async ({ page, request }) => {
    test.setTimeout(120_000);
    const account = await openAccount(request);
    const name = `${prefix} break habit`;
    await account.habit(name);
    const day = dayKey(-10);

    await page.goto(`/?view=month&date=${day}`);
    await expect(habitsList(page)).toContainText(name);
    await expect(selectedCell(page)).not.toHaveAccessibleName(/On break/);
    await page.evaluate(() => { (window as unknown as { marker: boolean }).marker = true; });

    await serverAction(page, () => breakButton(page, 'Take a break').click());
    await expect(breakButton(page, 'Remove break')).toBeVisible();
    await expect(visible(page.getByText('On break', { exact: true })).first()).toBeVisible();
    await expect(selectedCell(page)).toHaveAccessibleName(/On break/);

    await serverAction(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
    await expect(breakButton(page, 'Take a break')).toBeVisible();
    await expect(selectedCell(page)).not.toHaveAccessibleName(/On break/);
    expect(await account.breaksBetween(day, day)).toEqual([]);

    await serverAction(page, () => breakButton(page, 'Take a break').click());
    await expect(breakButton(page, 'Remove break')).toBeVisible();
    await serverAction(page, () => habitsList(page).getByRole('button', { name: 'Mark as complete' }).filter({ hasText: name }).click());
    await expect(visible(page.getByText('On break · 1 done', { exact: true })).first()).toBeVisible();
    await expect(selectedCell(page)).toHaveAccessibleName(/On break, 1 done/);
    expect(await page.evaluate(() => (window as unknown as { marker?: boolean }).marker), 'page was reloaded').toBe(true);

    await page.reload();
    await expect(visible(page.getByText('On break · 1 done', { exact: true })).first()).toBeVisible();
    await expect(selectedCell(page)).toHaveAccessibleName(/On break, 1 done/);

    await serverAction(page, () => breakButton(page, 'Remove break').click());
    await expect(breakButton(page, 'Take a break')).toBeVisible();
    await expect(selectedCell(page)).not.toHaveAccessibleName(/On break/);
    expect(await account.breaksBetween(day, day)).toEqual([]);
  });

  for (const [label, waitForBreak] of [['right after pressing Take a break', false], ['while the calendar is still loading', true]] as const) {
    test(`keeps a habit ticked ${label}`, async ({ page, request }) => {
      const account = await openAccount(request);
      const name = `${prefix} quick tick ${waitForBreak}`;
      const habitId = await account.habit(name);
      let release = () => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      let calendarReads = 0;
      let calendarAnswers = 0;
      await page.goto(`/?view=month&date=${dayKey(waitForBreak ? -12 : -11)}`);
      const row = habitsList(page).locator(`[data-habit-row="${habitId}"]`);
      await expect(row).toBeVisible();
      await page.route('**/api/calendar/range?*', async (route) => {
        calendarReads += 1;
        await held;
        calendarAnswers += 1;
        await route.continue().catch(() => {});
      });

      try {
        const tickSaved = page.waitForResponse(
          (response) => Boolean(response.request().headers()['next-action']) && Boolean(response.request().postData()?.includes(habitId))
        );
        await breakButton(page, 'Take a break').click();
        if (waitForBreak) await expect.poll(() => calendarReads).toBeGreaterThan(0);
        await row.getByRole('button', { name: 'Mark as complete' }).click();
        expect((await tickSaved).ok()).toBe(true);
        await expect.poll(() => calendarReads).toBeGreaterThan(0);
        expect(calendarAnswers, 'the tick waited for the calendar').toBe(0);
        await page.reload();
      } finally {
        release();
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
      await expect(row.getByRole('button', { name: 'Mark as incomplete' })).toBeVisible();
      await expect(breakButton(page, 'Remove break')).toBeVisible();
    });
  }

  test('keeps calendar data private and out of caches', async ({ page, playwright, baseURL }) => {
    const path = `/api/calendar/range?start=${dayKey(-6)}&end=${dayKey()}`;
    const signedIn = await page.request.get(path);
    expect(signedIn.status()).toBe(200);
    expect(await signedIn.json()).toHaveProperty('habits');
    expect(signedIn.headers()['cache-control']).toMatch(/private.*no-store/);

    const visitor = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const signedOut = await visitor.get(path, { maxRedirects: 0 });
    if (signedOut.status() !== 401) {
      expect(signedOut.status()).toBe(307);
      expect(signedOut.headers().location).toMatch(/\/login/);
    }
    expect(await signedOut.text()).not.toMatch(/habits|completions/);
    await visitor.dispose();
  });

  test('forgets skipped and moved days when a repeating plan becomes one day and repeats again', async ({ page, request }) => {
    test.setTimeout(120_000);
    const account = await openAccount(request);
    const name = `${prefix} mode switch`;
    const [monday, tuesday, wednesday, thursday, friday] = [0, 1, 2, 3, 4].map(lastWeek);
    const [{ id }] = await account.block(await account.habit(name), monday, '10:00');
    await account.changeDay(id, tuesday, { start_time: '15:00' });
    await account.changeDay(id, wednesday, { is_skipped: true });
    await account.changeDay(id, thursday, { moved_date: friday, start_time: '18:00' });

    const blocks = page.getByRole('button', { name: new RegExp(`^${name}, `) });
    const openDay = (date: string) => page.goto(`/planner?date=${date}&orientation=vertical&view=day`);
    const editor = page.getByRole('dialog', { name: 'Edit habit block' });
    const save = () => serverAction(page, () => editor.getByRole('button', { name: 'Save changes' }).click());

    await openDay(tuesday);
    await expect(blocks).toHaveAccessibleName(/at 15:00/);
    await openDay(wednesday);
    await expect(page.getByRole('region', { name: /^Day schedule/ })).toBeVisible();
    await expect(blocks).toHaveCount(0);

    await openDay(monday);
    await blocks.click();
    await editor.getByText('All future times', { exact: true }).click();
    await editor.getByText('Just this day', { exact: true }).click();
    await expect(editor.getByText('Replaces the repeating plan. Only this day stays.')).toBeVisible();
    await save();
    await expect(editor).toBeHidden();
    expect(await account.blockRow(id)).toMatchObject({ is_one_off: true, is_enabled: true, start_date: monday });
    expect(await account.changedDays(id)).toEqual([]);
    await openDay(friday);
    await expect(page.getByRole('region', { name: /^Day schedule/ })).toBeVisible();
    await expect(blocks).toHaveCount(0);

    await openDay(monday);
    await blocks.click();
    await editor.getByText("Every day it's due", { exact: true }).click();
    await save();
    await expect(editor).toBeHidden();
    expect(await account.blockRow(id)).toMatchObject({ is_one_off: false, is_enabled: true, start_date: monday });
    expect(await account.changedDays(id)).toEqual([]);
    for (const day of [tuesday, wednesday, thursday, friday]) {
      await openDay(day);
      await expect(blocks).toHaveCount(1);
      await expect(blocks).toHaveAccessibleName(/at 10:00/);
    }
  });

  test('tags a weekly habit planned after its week was met', async ({ page, request }) => {
    const account = await openAccount(request);
    const name = `${prefix} weekly met`;
    const habitId = await account.habit(name, { type: 'times_per_week', config: { times: 1 } });
    await account.complete(habitId, lastWeek(0));
    await account.block(habitId, lastWeek(3), '10:00', true);

    const row = habitsList(page).locator(`[data-habit-row="${habitId}"]`);
    await page.goto(`/?date=${lastWeek(3)}`);
    await expect(row.getByText('Planned', { exact: true })).toBeVisible();
    await page.goto(`/?date=${lastWeek(4)}`);
    await expect(habitsList(page)).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test('picks break dates, shows them again, and reports an overlap in the dialog', async ({ page, request }) => {
    const account = await openAccount(request);
    const [start, end, other] = [dayKey(-17), dayKey(-16), dayKey(-13)];
    await account.addBreak(other, other);

    await page.goto(`/?view=month&date=${start}`);
    await breakButton(page, 'Pick dates').click();
    let dialog = page.getByRole('dialog', { name: 'Add a break' });
    await expect(dialog.getByLabel('Start date')).toHaveValue(start);
    await expect(dialog.getByLabel('End date')).toHaveValue(start);
    await dialog.getByLabel('End date').fill(end);
    await serverAction(page, () => dialog.getByRole('button', { name: 'Save break' }).click());
    await expect(dialog).toBeHidden();

    await breakButton(page, 'Edit dates').click();
    dialog = page.getByRole('dialog', { name: 'Edit break' });
    await expect(dialog.getByLabel('Start date')).toHaveValue(start);
    await expect(dialog.getByLabel('End date')).toHaveValue(end);
    await dialog.getByLabel('End date').fill(other);
    await serverAction(page, () => dialog.getByRole('button', { name: 'Save break' }).click());
    await expect(dialog.getByRole('alert')).toContainText(/overlap/i);
    await expect(dialog).toBeVisible();
    expect((await account.breaksBetween(start, other)).map((row) => [row.start_date, row.end_date]))
      .toEqual([[start, end], [other, other]]);
  });

  test('task history says Completed in words, without ISO dates or raw types', async ({ page }) => {
    test.setTimeout(120_000);
    const name = `${prefix} history task`;
    await page.goto('/tasks');
    const box = page.getByRole('textbox', { name: 'Add a task' });
    await box.fill(name);
    await box.press('Enter');
    const row = page.getByRole('list', { name: 'Open tasks' }).getByRole('listitem').filter({ hasText: name });
    await expect(row).not.toHaveAttribute('aria-busy', 'true');
    await row.locator('[data-task-name]').click();
    const sheet = page.getByRole('dialog', { name: 'Task' });
    await sheet.getByRole('button', { name: 'Add to a day' }).click();
    await sheet.getByRole('button', { name: 'Today', exact: true }).click();
    await sheet.getByRole('radio', { name: 'Yes / No' }).click();
    await sheet.getByRole('button', { name: 'Schedule', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Remove from day' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await serverAction(page, () => row.getByRole('button', { name: `Mark ${name} complete` }).click());

    await page.goto('/tasks/history');
    const entry = page.getByRole('listitem', { name: `Completed: ${name}` });
    await expect(entry).toBeVisible();
    await expect(entry.getByText('Completed', { exact: true })).toBeVisible();
    await expect(entry).not.toContainText(/\d{4}-\d{2}-\d{2}/);
    await expect(entry).not.toContainText('yes_no');
  });
});
