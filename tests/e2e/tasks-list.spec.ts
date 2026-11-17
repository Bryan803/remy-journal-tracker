import { expect, test, type Locator, type Page } from '@playwright/test';

// The Tasks list end to end. Every name starts with `e2e-` so auth.setup removes leftovers.

const stamp = () => `e2e-tl-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

const openList = (page: Page) => page.getByRole('list', { name: 'Open tasks' });
const doneList = (page: Page) => page.getByRole('list', { name: 'Done tasks' });
const rowOf = (list: Locator, name: string) => list.getByRole('listitem').filter({ hasText: name });

async function quickAdd(page: Page, name: string) {
  const box = page.getByRole('textbox', { name: 'Add a task' });
  await box.fill(name);
  await box.press('Enter');
  const row = rowOf(openList(page), name);
  await expect(row).toBeVisible();
  // The row appears at once and is saved a moment later; wait for the save before navigating.
  await expect(row).not.toHaveAttribute('aria-busy', 'true');
}

async function openDone(page: Page) {
  const toggle = page.getByRole('button', { name: /^Done · \d+$/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(doneList(page)).toBeVisible();
}

/** Home folds the day list away when everything on it is done; unfold it if so (other tests may leave tasks open). */
async function expectCompletedOnHome(page: Page, name: string) {
  const completed = page.getByRole('button', { name: `Mark ${name} incomplete` });
  const folded = page.getByRole('button', { name: /^All \d+ done · Show$/ });
  await expect(completed.or(folded)).toBeVisible();
  if (await folded.isVisible()) await folded.click();
  await expect(completed).toBeVisible();
}

async function openTask(page: Page, name: string) {
  await rowOf(openList(page), name).locator('[data-task-name]').click();
  const sheet = page.getByRole('dialog', { name: 'Task' });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function schedule(page: Page, name: string, chip: 'Today' | 'Tomorrow') {
  const sheet = await openTask(page, name);
  await sheet.getByRole('button', { name: 'Add to a day' }).click();
  await sheet.getByRole('button', { name: chip, exact: true }).click();
  await sheet.getByRole('radio', { name: 'Yes / No' }).click();
  await sheet.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Remove from day' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(sheet).toBeHidden();
}

test.describe('Tasks list', () => {
  test('quick-adds tasks, newest first', async ({ page }) => {
    const first = `${stamp()}-first`;
    const second = `${stamp()}-second`;
    await page.goto('/tasks');
    await quickAdd(page, first);
    await quickAdd(page, second);

    await expect.poll(async () => {
      const names = await openList(page).locator('[data-task-name]').allTextContents();
      return names.indexOf(second) !== -1 && names.indexOf(second) < names.indexOf(first);
    }).toBe(true);

    // Still newest-first once it is saved and the page is reloaded.
    await page.reload();
    await expect.poll(async () => {
      const names = await openList(page).locator('[data-task-name]').allTextContents();
      return names.indexOf(first) !== -1 && names.indexOf(second) !== -1 && names.indexOf(second) < names.indexOf(first);
    }).toBe(true);
  });

  test('ticks a task into Done and un-ticks it again', async ({ page }) => {
    const name = stamp();
    await page.goto('/tasks');
    await quickAdd(page, name);

    await rowOf(openList(page), name).getByRole('button', { name: `Mark ${name} complete` }).click();
    await expect(rowOf(openList(page), name)).toHaveCount(0);

    await openDone(page);
    const done = rowOf(doneList(page), name);
    await expect(done).toBeVisible();
    await done.getByRole('button', { name: `Mark ${name} incomplete` }).click();

    await expect(rowOf(openList(page), name)).toBeVisible();
    await expect(rowOf(doneList(page), name)).toHaveCount(0);
  });

  test('adds a note and sub-items, and the row counts them', async ({ page }) => {
    const name = stamp();
    const [one, two] = [`${name}-one`, `${name}-two`];
    await page.goto('/tasks');
    await quickAdd(page, name);

    const sheet = await openTask(page, name);
    await sheet.getByRole('textbox', { name: 'Note' }).fill('e2e note body');
    // The note saves when you leave it.
    await sheet.getByRole('textbox', { name: 'Add an item' }).click();
    const items = sheet.getByRole('textbox', { name: 'Add an item' });
    await items.fill(one);
    await items.press('Enter');
    await expect(sheet.getByRole('button', { name: `Mark ${one} done` })).toBeVisible();
    await items.fill(two);
    await items.press('Enter');
    await expect(sheet.getByRole('button', { name: `Mark ${two} done` })).toBeVisible();

    await sheet.getByRole('button', { name: `Mark ${one} done` }).click();
    await expect(sheet.getByRole('button', { name: `Mark ${one} not done` })).toBeVisible();

    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sheet).toBeHidden();

    const row = rowOf(openList(page), name);
    await expect(row).toContainText('1/2');
    await expect(row).toContainText('Has a note');

    // It is all stored: reopen after a reload.
    await page.reload();
    await expect(rowOf(openList(page), name)).toContainText('1/2');
    const reopened = await openTask(page, name);
    await expect(reopened.getByRole('textbox', { name: 'Note' })).toHaveValue('e2e note body');
  });

  test('a task scheduled for today lives in the day list on Home, not the Tasks card', async ({ page }) => {
    const name = stamp();
    await page.goto('/tasks');
    await quickAdd(page, name);
    await schedule(page, name, 'Today');
    await expect(rowOf(openList(page), name)).toContainText('Today');

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
    const complete = page.getByRole('button', { name: `Mark ${name} complete` });
    await expect(complete).toBeVisible();
    // The Home Tasks card leaves it out so it is not shown twice.
    await expect(page.getByRole('list', { name: 'Open tasks' }).getByText(name)).toHaveCount(0);

    await complete.click();
    await expectCompletedOnHome(page, name);

    await page.goto('/tasks');
    await openDone(page);
    await expect(rowOf(doneList(page), name)).toBeVisible();
    await expect(rowOf(openList(page), name)).toHaveCount(0);
  });

  test('ticking a task scheduled for tomorrow completes its day task', async ({ page }) => {
    const name = stamp();
    await page.goto('/tasks');
    await quickAdd(page, name);
    await schedule(page, name, 'Tomorrow');

    await rowOf(openList(page), name).getByRole('button', { name: `Mark ${name} complete` }).click();
    await expect(rowOf(openList(page), name)).toHaveCount(0);

    // Ticking an early task pulls its day task onto today, completed.
    await page.goto('/');
    await expectCompletedOnHome(page, name);
  });
});

test.describe('Tasks list on a phone', () => {
  test.use({ viewport: { width: 393, height: 851 }, hasTouch: true });

  test('the bottom bar has Tasks, and Journal sits under More', async ({ page }) => {
    await page.goto('/');
    const bar = page.locator('nav.fixed');
    await expect(bar.getByRole('link', { name: 'Tasks' })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Journal' })).toHaveCount(0);

    await bar.getByRole('button', { name: 'More destinations' }).click();
    await expect(page.getByRole('menu', { name: 'More destinations' }).getByRole('menuitem', { name: 'Journal' })).toBeVisible();

    await bar.getByRole('link', { name: 'Tasks' }).click();
    await expect(page).toHaveURL(/\/tasks$/);
  });
});
