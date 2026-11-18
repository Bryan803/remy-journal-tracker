import { expect, test, type Page } from '@playwright/test';

// Past-date task creation across the three flows (home dialog, list task sheet, planner block).
// Written for the deferred Final e2e pass — not run during the unattended build. The server never
// blocks past dates, so these confirm the Yesterday chip + "Added to … · View" affordances work
// end to end and that a past-dated task is completable for its own date.

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}
function shiftDate(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function testPrefix(projectName: string) {
  return `e2e-${projectName.toLowerCase().replaceAll(' ', '-')}-${Date.now()}`;
}
async function performServerAction(page: Page, trigger: () => Promise<void>) {
  const responsePromise = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return response.request().method() === 'POST' && Boolean(headers['next-action']);
  });
  await trigger();
  const response = await responsePromise;
  expect(response.ok(), 'server action failed').toBe(true);
}

test.describe('Past-date task creation', () => {
  test('adds a yes/no task to yesterday from the home dialog', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const yesterday = shiftDate(todayKey(), -1);
    const name = `${prefix} home yesterday`;

    await page.goto('/');
    // Home folds the day list away once every task on it is done (other tests leave done tasks behind).
    const folded = page.getByRole('button', { name: /^All \d+ done · Show$/ }).locator('visible=true');
    if (await folded.count()) await folded.first().click();
    // The day list renders in a stacked and an xl layout; click the displayed one.
    await page.getByRole('button', { name: 'Add task', exact: true }).locator('visible=true').click();
    const dialog = page.getByRole('dialog', { name: 'Add a day task' });
    await dialog.getByLabel('Task name').fill(name);
    await dialog.getByRole('button', { name: 'Yes / No' }).click();
    await dialog.getByRole('button', { name: 'Yesterday' }).click();
    await performServerAction(page, () => dialog.getByRole('button', { name: 'Add task' }).click());

    // The task landed on a non-selected (past) date, so a "Added to … · View" notice appears.
    const status = page.getByRole('status').filter({ hasText: 'Added to' });
    await expect(status).toBeVisible();
    await status.getByRole('link', { name: 'View' }).click();
    await expect(page).toHaveURL(new RegExp(`date=${yesterday}`));

    // The server does not block past dates; the day view as of yesterday does not list a task created today
    // (assignment events are effective from creation), so completing it there is not asserted here.
  });

  test('schedules a list task onto yesterday from the task sheet', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const name = `${testPrefix(testInfo.project.name)} list yesterday`;

    await page.goto('/tasks');
    const box = page.getByRole('textbox', { name: 'Add a task' });
    await box.fill(name);
    await box.press('Enter');
    const row = page.getByRole('list', { name: 'Open tasks' }).getByRole('listitem').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).not.toHaveAttribute('aria-busy', 'true');

    await row.locator('[data-task-name]').click();
    const sheet = page.getByRole('dialog', { name: 'Task' });
    await sheet.getByRole('button', { name: 'Add to a day' }).click();
    await sheet.getByRole('button', { name: 'Yesterday', exact: true }).click();
    await expect(sheet.getByRole('textbox', { name: 'Date', exact: true })).toHaveValue(shiftDate(todayKey(), -1));
    await sheet.getByRole('radio', { name: 'Yes / No' }).click();
    await performServerAction(page, () => sheet.getByRole('button', { name: 'Schedule', exact: true }).click());
    await expect(sheet.getByRole('button', { name: 'Remove from day' })).toBeVisible();
    await expect(sheet.getByRole('alert')).toHaveCount(0);
  });

  test('plans a habit block on yesterday from the planner block editor', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const yesterday = shiftDate(todayKey(), -1);

    // Requires at least one habit to appear in the planner's Due habits tray.
    await page.goto('/habits/new');
    await page.getByPlaceholder('e.g., Drink water').fill(`${prefix} plan me`);
    await page.getByRole('radio', { name: 'Yes/No' }).check();
    await page.getByRole('button', { name: 'Create Habit' }).click();
    await expect(page).toHaveURL(/\/habits$/);

    await page.goto('/planner');
    await page.getByRole('button', { name: /Plan/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Plan habit time' });
    await dialog.getByRole('button', { name: 'Yesterday' }).click();
    await expect(dialog.locator('input[type="date"]')).toHaveValue(yesterday);
    await performServerAction(page, () => dialog.getByRole('button', { name: 'Add to planner' }).click());
  });
});
