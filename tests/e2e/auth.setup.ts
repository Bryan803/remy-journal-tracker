import { expect, test as setup } from '@playwright/test';

const authFile = 'playwright/.auth/user.json';
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';

setup('authenticate the dedicated E2E account', async ({ page, request }) => {
  const url = requiredEnv('NEXT_PUBLIC_SUPABASE_URL');
  const anonKey = requiredEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  const email = requiredEnv('E2E_TEST_USER_EMAIL');
  const password = requiredEnv('E2E_TEST_USER_PASSWORD');

  const response = await request.post(`${url}/auth/v1/token?grant_type=password`, {
    data: { email, password },
    headers: { apikey: anonKey },
  });

  expect(response.ok(), await response.text()).toBeTruthy();
  const session = await response.json();
  expect(session.access_token).toBeTruthy();
  expect(session.refresh_token).toBeTruthy();

  const projectRef = new URL(url).hostname.split('.')[0];
  const sessionValue = `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;

  await page.context().addCookies([
    {
      name: `sb-${projectRef}-auth-token`,
      value: sessionValue,
      url: baseURL,
      sameSite: 'Lax',
    },
  ]);

  await page.goto('/habits');
  await expect(page).toHaveURL(/\/habits$/);
  await expect(page.getByRole('heading', { name: 'My Habits' })).toBeVisible();
  await page.context().storageState({ path: authFile });
});

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set to run authenticated E2E tests.`);
  }
  return value;
}
