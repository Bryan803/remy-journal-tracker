import { expect, test, type Page } from '@playwright/test';
import { dayKey, openAccount, serverAction, visible } from './account';

// The Planner on a phone, with touch input. Every name starts with `e2e-`.

const prefix = `e2e-pm-${Date.now()}`;
const breakDay = dayKey(-5);

const planner = (page: Page, date: string) => page.goto(`/planner?date=${date}&orientation=vertical&view=day`);

/** A real finger swipe up over the timeline, so the browser takes the pointer over to scroll. */
async function swipeTimeline(page: Page) {
  const scroller = page.locator('.planner-scroll');
  await scroller.scrollIntoViewIfNeeded();
  const before = await scroller.evaluate((element) => element.scrollTop);
  const box = (await scroller.boundingBox())!;
  const x = box.x + box.width - 30;
  const y = Math.min(box.y + box.height, page.viewportSize()!.height - 90) - 20;
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - step * 15 }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(before);
}

async function homeCount(page: Page) {
  const label = await visible(page.getByText(/^\d+ of \d+ habits complete$|^A slow day, by design$/)).first().innerText();
  const [done = 0, due = 0] = (label.match(/\d+/g) ?? []).map(Number);
  return { done, due };
}

test.describe('Planner on a phone', () => {
  let ownsBreakDay = false;

  test.afterEach(async ({ request }) => {
    const account = await openAccount(request);
    if (ownsBreakDay) await account.removeBreaks(breakDay, breakDay);
    ownsBreakDay = false;
    await account.removeByPrefix(prefix);
    expect(await account.leftovers(prefix)).toBe(0);
  });

  test('plans a habit that is not due as an all-day item and ticks it', async ({ page, request }) => {
    test.setTimeout(120_000);
    const account = await openAccount(request);
    const today = dayKey();
    const name = `${prefix} all day`;
    const notToday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 2) % 7;
    await account.habit(name, { type: 'specific_days', config: { days: [notToday] } });

    await page.goto(`/?date=${today}`);
    const before = await homeCount(page);
    await expect(visible(page.getByTestId('today-habits')).getByText(name)).toHaveCount(0);

    await planner(page, today);
    await page.getByRole('button', { name: 'Tray', exact: true }).tap();
    const tray = page.getByRole('dialog', { name: 'Tray' });
    await tray.getByRole('searchbox', { name: 'Search habits' }).fill(name);
    await expect(tray.getByRole('region', { name: 'All habits' })).toContainText(name);
    await tray.getByRole('region', { name: 'All habits' }).getByRole('button', { name: 'Plan', exact: true }).tap();

    const form = page.getByRole('dialog', { name: 'Plan habit time' });
    await expect(form.getByRole('radio', { name: 'Just this day' })).toBeChecked();
    await form.getByRole('switch', { name: 'All day' }).tap();
    await form.getByRole('button', { name: 'Add on the day reminder' }).tap();
    await expect(form.getByRole('button', { name: 'Remove On the day, 09:00' })).toBeVisible();
    await serverAction(page, () => form.getByRole('button', { name: 'Add to planner' }).tap());
    await expect(form).toBeHidden();

    const lane = page.getByLabel(/^All-day events for/);
    await lane.getByRole('button', { name: `${name}, all day, not done` }).tap();
    const editor = page.getByRole('dialog', { name: 'Edit habit block' });
    await serverAction(page, () => editor.getByRole('button', { name: 'Mark done' }).tap());
    await expect(editor.getByRole('button', { name: 'Mark done' })).toHaveAttribute('aria-pressed', 'true');
    await editor.getByRole('button', { name: 'Cancel' }).tap();
    await expect(lane.getByRole('button', { name: `${name}, all day, done` })).toBeVisible();

    await page.goto(`/?date=${today}`);
    const list = visible(page.getByTestId('today-habits'));
    await expect(list.getByRole('button', { name: 'Mark as incomplete' }).filter({ hasText: name })).toBeVisible();
    await expect(list.locator('[data-habit-row]').filter({ hasText: name })).toContainText('Planned');
    expect(await homeCount(page)).toEqual({ done: before.done + 1, due: before.due + 1 });
  });

  test('a tap after scrolling the timeline opens only the tapped block', async ({ page, request }) => {
    const account = await openAccount(request);
    const day = dayKey(-1);
    const name = `${prefix} tap target`;
    const otherName = `${prefix} other block`;
    await account.block(await account.habit(name), day, '10:00', true);
    await account.block(await account.habit(otherName), day, '12:00', true);

    await planner(page, day);
    const block = page.getByRole('button', { name: new RegExp(`^${name}, `) });
    await expect(block).toBeVisible();
    await swipeTimeline(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await block.tap();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Edit habit block' })).toContainText(name);
    // Late openers would show up after the tap's own events.
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('keeps a habit block on a break day and lets it be ticked', async ({ page, request }) => {
    const account = await openAccount(request);
    expect(await account.breaksBetween(dayKey(-6), dayKey(-4)), 'the E2E account already has a break here').toEqual([]);
    ownsBreakDay = true;
    const name = `${prefix} on break`;
    await account.block(await account.habit(name), breakDay, '08:00');
    await account.addBreak(breakDay, breakDay);

    await planner(page, breakDay);
    const block = page.getByRole('button', { name: new RegExp(`^${name}, .*On break`) });
    await expect(block).toBeVisible();
    await block.tap();
    const editor = page.getByRole('dialog', { name: 'Edit habit block' });
    await serverAction(page, () => editor.getByRole('button', { name: 'Mark done' }).tap());
    await expect(editor.getByRole('button', { name: 'Mark done' })).toHaveAttribute('aria-pressed', 'true');
    await editor.getByRole('button', { name: 'Cancel' }).tap();
    await expect(page.getByRole('button', { name: new RegExp(`^${name}, .*done, On break`) })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: new RegExp(`^${name}, .*done, On break`) })).toBeVisible();
  });
});
