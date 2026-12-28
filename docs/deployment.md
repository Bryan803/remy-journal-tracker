# Deployment

## Required environment variables

Configure these values for Preview and Production:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-or-anon-key
NEXT_PUBLIC_SITE_URL=https://your-domain.example
```

Never expose a service-role key through a `NEXT_PUBLIC_` variable.

For Google Calendar or Microsoft Outlook connections, also configure the
server-only provider credentials and `CALENDAR_TOKEN_ENCRYPTION_KEY` described
in [calendar integrations](calendar-integrations.md). Register calendar
callback URLs for this environment's canonical origin. These settings are
separate from Google sign-in configuration.

## Continuous integration

GitHub Actions runs a clean install, lint, typecheck, unit tests, production
build, dependency audit, and public browser tests. Configure these repository
variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Authenticated browser tests use the protected `e2e` environment and these
secrets:

- `E2E_TEST_USER_EMAIL`
- `E2E_TEST_USER_PASSWORD`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Use a dedicated test account.

Authenticated CI runs only on manual workflow dispatch with
`run_authenticated_e2e` enabled. Default PR/main CI covers quality and public
browser checks.

## Vercel

1. Import the GitHub repository.
2. Configure the required environment variables for Preview and Production.
3. Enable Deployment Protection for preview deployments.
4. Add each deployed `/auth/callback` URL to the Supabase Auth redirect
   allowlist.
5. Add the Supabase provider callback and approved application domains to the
   Google OAuth configuration.

## Database migrations

Apply pending files from `supabase/migrations/` before deploying the app or the
`send-reminders` Edge Function. Both read the columns added by
`20261228120000_planner_block_modes.sql`.

## Release checks

- Sign in with Google and reload an authenticated page.
- Open Habits, Journal, Statistics, and Settings.
- Create and record a habit.
- Save a journal entry, upload an image, reload it, and delete the image.
- Export and import a small habit backup.
- Check the browser console and Vercel logs for errors.
- Run Lighthouse with the mobile preset in authenticated and unauthenticated
  sessions.

## Historical release validation

The results below describe an earlier release, not the latest build. Re-run
release checks for each deployment.

- Production build: `28edd64`.
- Quality, public browser, and authenticated browser checks passed before
  release.
- Manual production smoke testing was confirmed.
- Unauthenticated mobile Lighthouse: Performance 100, Accessibility 100, and
  Best Practices 96.
- The previous Vercel deployment remains available through Rollback.

## Monitoring and rollback

- Monitor Vercel function logs and deployment status.
- Monitor Supabase Auth, database, and storage usage.
- If an application release fails, promote the previous successful Vercel
  deployment.
- Do not reverse a database migration by deleting user data. Use a reviewed
  forward migration or restore a verified backup.
