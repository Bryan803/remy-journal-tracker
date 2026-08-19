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
      name: 'Increase count (hold for +5)',
    });
    await performServerAction(page, () => increaseCount.click());
    await page.reload();
    await expect(countCard).toContainText('1');
    await increaseCount.evaluate((element) =>
      element.scrollIntoView({ block: 'center' })
    );
    await increaseCount.focus();
    await performServerAction(page, () => page.keyboard.press('Enter'));
    await page.reload();
    await expect(page.locator('[data-testid^="habit-count-"]')).toContainText('2');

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

  test('manually saves journal changes and uploads then deletes an attachment', async (
    { page },
    testInfo
  ) => {
    const prefix = testPrefix(testInfo.project.name);
    const date = new Date().toISOString().slice(0, 10);
    const heading = `${prefix} journal entry`;
    const content = `# ${heading}`;

    await page.goto(`/journal/${date}/edit`);
    const editor = page.getByPlaceholder('Write your thoughts for today...');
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
    await expect(page.getByPlaceholder('Write your thoughts for today...')).toHaveValue(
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
    ).toBeVisible();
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

    await page.locator('input[type="file"]').setInputFiles({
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
  options: { target?: string; unit?: string; categoryName?: string } = {}
) {
  await page.goto('/habits/new');
  await page.getByPlaceholder('e.g., Drink water').fill(name);
  await page.getByRole('radio', { name: type }).check();

  if (options.target) {
    await page.locator('input[type="number"]').first().fill(options.target);
  }
  if (options.unit) {
    await page.getByPlaceholder('e.g., glasses').fill(options.unit);
  }
  if (options.categoryName) {
    await page.getByRole('button', { name: 'Create a category' }).click();
    await page.getByPlaceholder('Category name').fill(options.categoryName);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByRole('option', { name: options.categoryName })).toHaveCount(1);
  }

  await page.getByRole('button', { name: 'Create Habit' }).click();
  await expect(page).toHaveURL(/\/habits$/);
  await page.getByRole('link', { name: /All habits/ }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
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
