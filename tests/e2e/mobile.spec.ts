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

  await page.getByRole('link', { name: /All habits/ }).click();
  await page.getByRole('link', { name: new RegExp(habitName) }).click();
  const completionResponse = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return response.request().method() === 'POST' && Boolean(headers['next-action']);
  });
  await page.getByRole('button', { name: 'Mark as complete' }).click();
  expect((await completionResponse).ok()).toBe(true);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Mark as incomplete' })).toBeVisible();
});

test.afterEach(async ({ page, request }) => {
  // Remove notes created by the FAB test even when it fails.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return;
  // Supabase SSR may split the session cookie into `.0`, `.1`, ... chunks.
  const parts = (await page.context().cookies())
    .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (parts.length === 0) return;
  const raw = parts.map((c) => c.value).join('');
  const session = JSON.parse(Buffer.from(raw.replace(/^base64-/, ''), 'base64url').toString());
  const endpoint = new URL('/rest/v1/notes', url);
  endpoint.searchParams.set('title', 'like.e2e-fab-*');
  await request.delete(endpoint.toString(), {
    headers: { apikey: anonKey, Authorization: `Bearer ${session.access_token}`, Prefer: 'return=minimal' },
  });
});

test('keeps the Notes New button pinned to the viewport while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/notes');
  const fab = page.getByRole('button', { name: 'New note' });
  await expect(fab).toBeVisible();

  // Make sure the page is tall enough to scroll (cleaned up by auth.setup via the e2e- prefix).
  const body = 'Long body line for scroll height. '.repeat(20);
  for (let i = 0; i < 8; i++) {
    await fab.click();
    await page.getByPlaceholder('Title').fill(`e2e-fab-${Date.now()}-${i}`);
    await page.getByPlaceholder('Details (optional)').fill(body);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  }

  const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(scrollHeight).toBeGreaterThan(667 * 1.5);

  const nav = page.locator('nav').filter({ has: page.getByRole('link', { name: 'Habits' }) }).last();
  for (const fraction of [0, 0.5, 1]) {
    await page.evaluate((f) => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * f), fraction);
    await page.waitForTimeout(150);
    const box = await fab.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box, `FAB box at scroll ${fraction}`).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    const navBox = await nav.boundingBox();
    if (navBox) expect(box!.y + box!.height).toBeLessThanOrEqual(navBox.y);
  }
});
