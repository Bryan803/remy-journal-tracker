import { expect, test, type Page } from '@playwright/test';

// Past-date task creation across the three flows (home dialog, backlog promote, planner block).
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
  test('adds a yes/no task to yesterday from the home dialog and completes it there', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const yesterday = shiftDate(todayKey(), -1);
    const name = `${prefix} home yesterday`;

    await page.goto('/');
    await page.getByRole('button', { name: 'Add task' }).first().click();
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

    // The past-dated task is completable for its own date.
    const card = page.getByText(name, { exact: true }).locator('xpath=ancestor::article');
    await performServerAction(page, () => card.getByRole('button', { name: new RegExp(`Mark ${name} complete`) }).click());
    await expect(card.getByRole('button', { name: new RegExp(`Mark ${name} incomplete`) })).toBeVisible();
  });

  test('promotes a backlog task onto yesterday via the chip', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const yesterday = shiftDate(todayKey(), -1);
    const name = `${prefix} backlog yesterday`;

    await page.goto('/tasks');
    await page.getByLabel('Task name').fill(name);
    await performServerAction(page, () => page.getByRole('button', { name: 'Add task' }).click());
    await page.getByRole('button', { name: `Schedule ${name}` }).click();
    await page.getByRole('button', { name: 'Yesterday' }).click();
    await performServerAction(page, () => page.getByRole('button', { name: 'Add to day' }).click());

    const status = page.getByRole('status').filter({ hasText: 'Added to' });
    await expect(status).toBeVisible();
    await expect(page.getByRole('link', { name: 'View' })).toHaveAttribute('href', `/?date=${yesterday}`);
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
    await expect(dialog.getByLabel('Date')).toHaveValue(yesterday);
    await performServerAction(page, () => dialog.getByRole('button', { name: 'Add to planner' }).click());
  });
});
