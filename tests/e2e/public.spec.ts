import { test, expect } from '@playwright/test';

test.describe('Home Page', () => {
  test('should display the app title', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main h1')).toContainText('re;my');
  });

  test('should have correct meta title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/re;my/);
  });
});

test.describe('Navigation', () => {
  test('should navigate to login page', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('main h1')).toContainText('re;my');
  });

  test('should redirect unauthenticated users from protected routes', async ({
    page,
  }) => {
    const protectedRoutes = [
      '/habits',
      '/habits/new',
      '/journal',
      '/stats',
      '/settings',
      '/settings/categories',
      '/settings/data',
      '/settings/quotes',
    ];

    for (const route of protectedRoutes) {
      await page.goto(route);
      await expect(page).toHaveURL(/login/);
    }
  });

  test('should redirect unauthenticated users from stats page', async ({
    page,
  }) => {
    await page.goto('/stats');
    await expect(page).toHaveURL(/login/);
  });

  test('should redirect unauthenticated users from day view', async ({
    page,
  }) => {
    const today = new Date().toISOString().split('T')[0];
    await page.goto(`/day/${today}`);
    await expect(page).toHaveURL(/login/);
  });
});

test.describe('Static Pages', () => {
  test('login page should load correctly', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
    await expect(page.locator('aside')).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  });

  test('password recovery routes remain public and do not show app navigation', async ({ page }) => {
    for (const route of ['/forgot-password', '/reset-password']) {
      await page.goto(route);
      await expect(page).not.toHaveURL(/login/);
      await expect(page.locator('aside')).toHaveCount(0);
      await expect(page.getByRole('navigation')).toHaveCount(0);
    }
  });

});
