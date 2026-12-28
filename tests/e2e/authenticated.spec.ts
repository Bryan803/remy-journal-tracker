import { expect, test, type Page } from '@playwright/test';

test.describe('Authenticated journeys', () => {
  test('keeps the authenticated session after a reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your month at a glance' })).toBeVisible();

    await page.reload();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Your month at a glance' })).toBeVisible();

    await page.goto('/settings');
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'Settings' })
    ).toBeVisible();

    await page.goto('/stats');
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'Statistics' })
    ).toBeVisible();
  });

  test('creates and tracks every habit type', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);

    const yesNoName = `${prefix} yes-no`;
    await createHabit(page, yesNoName, 'Yes/No');
    await performServerAction(page, () =>
      page.getByRole('button', { name: 'Mark as complete' }).click()
    );
    await page.reload();
    await expect(page.getByRole('button', { name: 'Mark as incomplete' })).toBeVisible();

    const trackerName = `${prefix} tracker`;
    await createHabit(page, trackerName, 'Tracker');
    await performServerAction(page, () => page.getByRole('button', { name: 'No', exact: true }).click());
    await page.reload();
    await expect(page.getByRole('button', { name: 'No', exact: true })).toHaveAttribute('aria-pressed', 'true');

    const countName = `${prefix} count`;
    await createHabit(page, countName, 'Count', { target: '2', unit: 'cups' });
    const countCard = page.locator('[data-testid^="habit-count-"]');
    const increaseCount = countCard.getByRole('button', {
      name: `Increase ${countName} count`,
    });
    await performServerAction(page, () => increaseCount.click());
    await page.reload();
    // The field is an add/subtract box that clears after Enter; the saved total shows in the label.
    const countInput = countCard.getByRole('textbox', {
      name: `${countName} count`,
    });
    await expect(countCard).toContainText('1 / 2 cups');
    await countInput.fill('1');
    await performServerAction(page, () => countInput.press('Enter'));
    await page.reload();
    await expect(page.locator('[data-testid^="habit-count-"]')).toContainText('2 / 2 cups');

    const timedName = `${prefix} timed`;
    await createHabit(page, timedName, 'Timed', { target: '1' });
    const timedCard = page.locator('[data-testid^="habit-timed-"]');
    await timedCard.getByRole('button', { name: 'Start timer' }).click();
    await expect(timedCard.getByRole('button', { name: 'Pause timer' })).toBeVisible();
    await page.waitForTimeout(1_100);
    await timedCard.getByRole('button', { name: 'Pause timer' }).click();
    await expect(timedCard).toContainText(/0:0[1-9]/);
    await performServerAction(page, () =>
      timedCard.getByRole('button', { name: 'Stop and save timer' }).click()
    );
    await page.reload();
    await expect(page.locator('[data-testid^="habit-timed-"]')).toContainText(
      /0:0[1-9]/
    );

    const inputName = `${prefix} input`;
    const response = `${prefix} completed`;
    await createHabit(page, inputName, 'Input');
    const inputCard = page.locator('[data-testid^="habit-input-"]');
    await inputCard.getByRole('button', { name: inputName }).click();
    await inputCard.getByPlaceholder('Enter your response...').fill(response);
    await performServerAction(page, () =>
      inputCard.getByRole('button', { name: 'Save' }).click()
    );
    await page.reload();
    const reloadedInputCard = page.locator('[data-testid^="habit-input-"]');
    await reloadedInputCard.getByRole('button', { name: inputName }).click();
    await expect(reloadedInputCard.getByPlaceholder('Enter your response...')).toHaveValue(
      response
    );
  });

  test('archives a habit, keeps its history, and restores it', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const name = `${testPrefix(testInfo.project.name)} archive`;
    await createHabit(page, name, 'Yes/No');
    await performServerAction(page, () =>
      page.getByRole('button', { name: 'Mark as complete' }).click()
    );

    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await performServerAction(page, () => page.getByRole('button', { name: 'Archive habit' }).click());
    await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();

    await page.goto('/habits');
    const archivedLink = page.getByRole('link', { name: /^Archived/ });
    await expect(archivedLink).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    await archivedLink.click();
    await page.getByRole('link', { name: new RegExp(name) }).click();
    await page.getByRole('link', { name: 'View habit statistics' }).click();
    await expect(page.getByRole('region', { name: `${name} entries` }).getByRole('listitem')).toHaveCount(1);

    await page.goBack();
    await performServerAction(page, () => page.getByRole('button', { name: 'Restore' }).click());
    await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
    await page.goto('/habits');
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  });

  test('logs a signed numeric tracker and manages the Home quote', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const trackerName = `${prefix} numeric tracker`;

    await createHabit(page, trackerName, 'Tracker', {
      trackerMode: 'Number',
      trackerUnit: 'points',
    });
    const valueInput = page.getByLabel('Value (points)');
    await valueInput.fill('-1.5');
    await performServerAction(page, () => valueInput.press('Enter'));
    await page.reload();
    await expect(page.getByLabel('Value (points)')).toHaveValue('-1.5');
    await expect(page.getByText('Latest').locator('..')).toContainText('-1.5 points');
    await expect(page.getByText('Average').locator('..')).toContainText('-1.5 points');

    await page.goto('/stats');
    await expect(page.getByRole('heading', { name: 'Recorded value trends' })).toBeVisible();
    const trendCard = page.getByRole('heading', { name: trackerName }).locator('xpath=ancestor::article');
    await expect(trendCard).toContainText('Latest');
    await expect(trendCard).toContainText('-1.5 points');
    await trendCard.getByText(`View ${trackerName} numeric history`).click();
    await expect(trendCard.getByRole('table', { name: `${trackerName} numeric history` })).toBeVisible();

    const quoteText = `${prefix} quote ${'Keep moving with patience and attention. '.repeat(7)}`.trim();
    await page.goto('/settings/quotes');
    await page.getByRole('button', { name: 'New quote' }).click();
    const dialog = page.getByRole('dialog', { name: 'New quote' });
    await dialog.getByLabel('Excerpt').fill(quoteText);
    await dialog.getByLabel(/Author/).fill('E2E author');
    await performServerAction(page, () => dialog.getByLabel(/Author/).press('Enter'));
    await expect(page.getByText(`“${quoteText}”`)).toBeVisible();

    await page.goto('/');
    const disclosure = page.getByRole('button', { name: 'Show more' });
    await expect(disclosure).toBeVisible();
    await disclosure.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-controls', 'home-hero-title');
    await expect(page.locator('#home-hero-title')).toContainText(quoteText);
    await expect(page.getByText('— E2E author')).toBeVisible();
  });

  test('shares dated task state and keeps future tasks planning-only', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const prefix = testPrefix(testInfo.project.name);
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = shiftDate(today, 1);
    const taskName = `${prefix} dated task`;

    await page.goto(`/day/${today}`);
    await page.getByRole('button', { name: 'Add task' }).click();
    let dialog = page.getByRole('dialog', { name: 'Add a day task' });
    await dialog.getByLabel('Task name').fill(taskName);
    await dialog.getByLabel('Target').fill('2');
    await dialog.getByLabel('Unit').fill('steps');
    await performServerAction(page, () => dialog.getByLabel('Unit').press('Enter'));
    let taskCard = page.getByText(taskName, { exact: true }).locator('xpath=ancestor::article');
    await performServerAction(page, () => taskCard.getByRole('button', { name: `Increase ${taskName} progress` }).click());
    await expect(taskCard).toContainText('1 / 2 steps');
    await expect(taskCard).not.toHaveAttribute('aria-busy', 'true');

    await page.goto(`/?view=day&date=${today}`);
    // Home renders the day list in a stacked and an xl layout; only one is displayed.
    taskCard = page.locator('article:visible').filter({ has: page.getByText(taskName, { exact: true }) });
    await expect(taskCard).toContainText('1 / 2 steps');
    await performServerAction(page, () => taskCard.getByRole('button', { name: `Increase ${taskName} progress` }).click());
    // Completing the last task folds Home's day list away, so the card may disappear; the action response is awaited above.
    await page.goto(`/day/${today}`);
    taskCard = page.getByText(taskName, { exact: true }).locator('xpath=ancestor::article');
    await expect(taskCard).toContainText('2 / 2 steps');

    const plannedName = `${prefix} planned task`;
    await page.goto(`/day/${tomorrow}`);
    await expect(page.getByText(/Future dates are for planning/)).toBeVisible();
    await page.getByRole('button', { name: 'Add task' }).click();
    dialog = page.getByRole('dialog', { name: 'Add a day task' });
    await dialog.getByLabel('Task name').fill(plannedName);
    await performServerAction(page, () => dialog.getByLabel('Task name').press('Enter'));
    taskCard = page.getByText(plannedName, { exact: true }).locator('xpath=ancestor::article');
    await expect(taskCard.getByText('Planned', { exact: true })).toBeVisible();
    await expect(taskCard.getByRole('button', { name: `Increase ${plannedName} progress` })).toHaveCount(0);
    await taskCard.getByRole('button', { name: `Actions for ${plannedName}` }).click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Edit day task' });
    await expect(dialog.getByText(/cannot be changed/)).toBeVisible();
    await dialog.getByLabel('Task name').fill(`${plannedName} edited`);
    await performServerAction(page, () => dialog.getByLabel('Task name').press('Enter'));
    await expect(page.getByText(`${plannedName} edited`, { exact: true })).toBeVisible();
  });

  test('manually saves journal changes and uploads then deletes an attachment', async (
    { page },
    testInfo
  ) => {
    const prefix = testPrefix(testInfo.project.name);
    const date = new Date().toISOString().slice(0, 10);
    const heading = `${prefix} journal entry`;
    const content = `# ${heading}`;

    await page.goto(`/journal/${date}/edit`);
    const editor = page.getByRole('textbox', { name: 'Journal writing' });
    await editor.fill(content);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Entry saved' })
    ).toBeVisible();
    await expect(page.getByText(/Last saved:/)).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(new RegExp(`/journal/${date}$`));
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await page.getByRole('link', { name: 'Edit Entry' }).click();
    await expect(page).toHaveURL(new RegExp(`/journal/${date}/edit$`));
    await expect(page.getByRole('textbox', { name: 'Journal writing' })).toHaveText(
      content
    );

    const attachmentInput = page.locator('input[type="file"]').first();
    await attachmentInput.setInputFiles({
      name: 'remy-e2e.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL8WAAAAABJRU5ErkJggg==',
        'base64'
      ),
    });

    await expect(
      page.getByRole('alert').filter({ hasText: 'Uploaded remy-e2e.png' })
    ).toBeVisible({ timeout: 15_000 });
    const attachment = page.getByAltText('Attachment');
    await expect(attachment).toHaveCount(1, { timeout: 15_000 });
    await page.reload();
    await expect(page.getByAltText('Attachment')).toHaveCount(1, {
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Back to Entry' }).click();
    await expect(page).toHaveURL(new RegExp(`/journal/${date}$`));
    await page.getByRole('button', { name: 'Open image 1 of 1' }).click();
    await expect(page.getByRole('dialog', { name: 'Image viewer' })).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText(
      '125%'
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Image viewer' })).toHaveCount(
      0
    );
    await page.getByRole('link', { name: 'Edit Entry' }).click();
    // Attachments sit inside the collapsed "Entry details" disclosure on the edit page.
    await page.locator('summary', { hasText: 'Entry details' }).click();
    await page.getByRole('button', { name: 'Delete attachment' }).click();
    await expect(attachment).toHaveCount(0);
  });

  test('manages categories and exports then imports habits', async ({ page }, testInfo) => {
    const prefix = testPrefix(testInfo.project.name);
    const categoryName = `${prefix} category`;

    await page.goto('/settings/categories');
    await page.getByRole('button', { name: 'Add Category' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill(categoryName);
    await page.getByRole('button', { name: 'Save category' }).click();
    await expect(page.getByText(categoryName)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Settings' })).toHaveAttribute(
      'href',
      '/settings'
    );

    const habitName = `${prefix} export habit`;
    await createHabit(page, habitName, 'Yes/No', {
      categoryName: `${prefix} inline category`,
    });
    await page.goto('/settings/data');
    await expect(page.getByRole('link', { name: 'Back to Settings' })).toHaveAttribute(
      'href',
      '/settings'
    );

    const downloadPromise = page.waitForEvent('download');
    await page
      .getByRole('button', {
        name: 'Habits JSON with schedules and categories',
      })
      .click();
    const download = await downloadPromise;
    const exported = JSON.parse(await download.createReadStream().then(readStream));
    const exportedHabit = exported.find(
      (habit: { name: string }) => habit.name === habitName
    );
    expect(exportedHabit).toBeTruthy();

    await page.locator('input[type="file"][accept=".json"]').setInputFiles({
      name: 'habits-export.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([exportedHabit])),
    });
    await expect(page.getByRole('status')).toContainText(/Imported \d+ habits\./);
  });
});

async function createHabit(
  page: Page,
  name: string,
  type: 'Yes/No' | 'Tracker' | 'Count' | 'Timed' | 'Input',
  options: {
    target?: string;
    unit?: string;
    categoryName?: string;
    trackerMode?: 'Choice' | 'Number';
    trackerUnit?: string;
  } = {}
) {
  await page.goto('/habits/new');
  await page.getByPlaceholder('e.g., Drink water').fill(name);
  await page.getByRole('radio', { name: type }).check();

  if (options.trackerMode) {
    await page.getByRole('button', { name: options.trackerMode, exact: true }).click();
  }
  if (options.trackerUnit) {
    await page.getByLabel(/Unit \(optional\)/).fill(options.trackerUnit);
  }

  if (options.target) {
    await page.getByLabel(type === 'Timed' ? 'Target (minutes)' : 'Target', { exact: true }).fill(options.target);
  }
  if (options.unit) {
    await page.getByPlaceholder('e.g., glasses').fill(options.unit);
  }
  if (options.categoryName) {
    await page.getByRole('button', { name: 'Create a category' }).click();
    await page.getByPlaceholder('Category name').fill(options.categoryName);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByRole('combobox', { name: 'Category' })).toContainText(options.categoryName);
  }

  await page.getByRole('button', { name: 'Create Habit' }).click();
  await expect(page).toHaveURL(/\/habits$/);
  await page.getByRole('link', { name: /All habits/ }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

function shiftDate(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function testPrefix(projectName: string) {
  return `e2e-${projectName.toLowerCase().replaceAll(' ', '-')}-${Date.now()}`;
}

async function readStream(stream: NodeJS.ReadableStream | null): Promise<string> {
  if (!stream) {
    throw new Error('The export download did not provide a readable stream.');
  }

  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function performServerAction(page: Page, trigger: () => Promise<void>) {
  const responsePromise = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return response.request().method() === 'POST' && Boolean(headers['next-action']);
  });
  await trigger();
  const response = await responsePromise;
  expect(response.ok(), 'Habit completion server action failed').toBe(true);
}
