import { expect, test } from '@playwright/test';

test('keeps a mobile session and tracks a newly created habit', async ({ page }) => {
  const habitName = `e2e-mobile-${Date.now()}`;

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Habits' })).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: 'Habits' }).click();
  await expect(page).toHaveURL(/\/habits$/);

  await page.getByRole('link', { name: /Add habit|Create habit/i }).first().click();
  await page.getByPlaceholder('e.g., Drink water').fill(habitName);
  await page.getByRole('radio', { name: 'Yes/No' }).check();
  await page.getByRole('button', { name: 'Create Habit' }).click();

  await page.getByRole('link', { name: new RegExp(habitName) }).click();
  await page.getByRole('button', { name: 'Mark as complete' }).click();
  await expect(page.getByRole('button', { name: 'Mark as incomplete' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Mark as incomplete' })).toBeVisible();
});
