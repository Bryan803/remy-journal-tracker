import { expect, test as setup, type APIRequestContext } from '@playwright/test';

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

  await cleanupE2EArtifacts(request, url, anonKey, session.access_token);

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

async function cleanupE2EArtifacts(
  request: APIRequestContext,
  supabaseUrl: string,
  anonKey: string,
  accessToken: string
) {
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken}`,
    Prefer: 'return=minimal',
  };

  // The account is dedicated to E2E. Scope cleanup to the explicit prefix so
  // retries do not accumulate hundreds of habits and distort performance.
  await deleteMatchingRows(request, supabaseUrl, 'habits', 'name', 'like.e2e-*', headers);
  await deleteMatchingRows(
    request,
    supabaseUrl,
    'categories',
    'name',
    'like.e2e-*',
    headers
  );
  await deleteMatchingRows(
    request,
    supabaseUrl,
    'journal_entries',
    'content_markdown',
    'like.# e2e-*',
    headers
  );
  await deleteMatchingRows(request, supabaseUrl, 'day_tasks', 'name', 'like.e2e-*', headers);
  // List tasks last: deleting one also removes its linked day task and checklist items.
  await deleteMatchingRows(request, supabaseUrl, 'tasks', 'name', 'like.e2e-*', headers);
  await deleteMatchingRows(request, supabaseUrl, 'quotes', 'excerpt', 'like.e2e-*', headers);
  await deleteMatchingRows(request, supabaseUrl, 'notes', 'title', 'like.e2e-*', headers);
}

async function deleteMatchingRows(
  request: APIRequestContext,
  supabaseUrl: string,
  table: string,
  column: string,
  filter: string,
  headers: Record<string, string>
) {
  const endpoint = new URL(`/rest/v1/${table}`, supabaseUrl);
  endpoint.searchParams.set(column, filter);
  const response = await request.delete(endpoint.toString(), { headers });
  expect(response.ok(), `E2E cleanup failed for ${table}: ${await response.text()}`).toBeTruthy();
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set to run authenticated E2E tests.`);
  }
  return value;
}
