# End-to-End Testing

Remy runs public-route checks on desktop and mobile Chromium by default. To
also run the authenticated journeys, provide a dedicated Supabase email/password
test account. Do not use a personal Google account or production user account.

## One-time test-account setup

1. In the Supabase project used for local development, create a separate email
   and password account for E2E testing. Confirm its email if your project
   requires confirmation.
2. Add the credentials to the ignored `.env.e2e.local` file:

   ```env
   E2E_TEST_USER_EMAIL=remy-e2e@example.com
   E2E_TEST_USER_PASSWORD=a-long-unique-test-password
   ```

3. Use the same two values as protected secrets in CI. Never commit them or a
   Playwright browser-state file.

## Running the suite

```bash
npx playwright install chromium
npm run test:e2e
```

Without the two E2E variables, the command still runs the public desktop and
mobile checks. With them present, Playwright signs in through Supabase's password
endpoint, stores a fresh session in `playwright/.auth/user.json`, and then runs
the signed-in journeys sequentially against that dedicated account.

The account's habits, journal entries, categories, and storage objects are test
data. Keep it isolated from real user data and clean it periodically in Supabase.

The break and phone Planner specs also create and delete rows directly through
the Supabase REST API, using `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY`. These must point at the same project as the app
under test. The specs stop if the account already has breaks in the past dates
they use.

## Testing a preview deployment

Set `PLAYWRIGHT_BASE_URL` to the root HTTPS URL of an accessible preview to run
the same suite without starting a local Next.js server. The preview must have
the Supabase browser variables configured, and its URL must be permitted by the
Supabase and OAuth redirect allowlists. Use the dedicated E2E account only.

```bash
PLAYWRIGHT_BASE_URL=https://preview.example.com npm run test:e2e
```

On Linux with a separately installed Chromium runtime, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable path.

## CI

Quality and public desktop/mobile checks run on pull requests and pushes to
`main`. Authenticated checks run only through **Actions → CI → Run workflow**
with `run_authenticated_e2e` enabled. They use the protected `e2e` environment
and require its Supabase URL/key plus the dedicated account credentials. A
successful default CI run does not mean authenticated journeys ran.

## Covered journeys

- Public and protected route boundaries on desktop and mobile Chromium
- Session persistence after a reload
- Creating and tracking Yes/No, Count, Timed, and Input habits
- Archiving a habit, reading its history, and restoring it
- Journal autosave, attachment upload, and attachment deletion
- Category creation plus habit export/import
- Dated task state, future planning, and past-date task creation/promotion
- Numeric tracker and quote-library flows
- Taking, undoing, and date-picking breaks from Home, and task history labels
- Planner on a phone with touch input: all-day habits, tapping after scrolling,
  and habit blocks on break days
- Responsive Calendar, Planner, Statistics, journal templates, and privacy checks
