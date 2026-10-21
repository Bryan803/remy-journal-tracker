# re;my — Habit tracker, journal, and planner

A personal productivity app built with Next.js 16, React 19, TypeScript,
Tailwind CSS 4, and Supabase. PostgreSQL Row Level Security scopes data to its
owner; journal images use private storage and signed URLs.

## Features

- **Habits:** Yes/No, Count, Timed, Clock time, Input, and Tracker (choice or
  signed number). Daily, specific-weekday, weekly-quota, and interval schedules;
  categories, per-entry notes, decimal count inputs, and configurable button steps.
- **Home and statistics:** selected-date editing, carried day tasks, completion
  calendars, streaks, rolling averages, range/scope filters, and full habit entry logs.
- **Tasks:** undated backlog with effort tags and ordering, promotion to dated
  tasks, past-date planning, and a 30-day history with deleted-task restoration.
- **Planner:** Day/Week views with vertical or horizontal timelines, recurring
  events, all-day spans, task sessions, habit blocks, drag-and-drop, in-app
  reminders, and daily logs with reusable typed templates.
- **Journal and notes:** CodeMirror Markdown live preview, checklists, journal
  templates, autosave, image captions/reordering/downloads, and pinned or
  completed notes with reminders.
- **Personalization:** light, dark, and peach blossom themes, profile time zone,
  quote library, responsive navigation, and PIN-protected private items.
- **Data:** section-based YAML backup/restore, legacy habit JSON/CSV exports,
  backlog TXT/Markdown/CSV exchange, and task-history JSON exchange.

## Connect an external calendar

Open **Settings → Planner & daily logs → Connected accounts**
(`/settings/planner`). Connect **Google Calendar** or **Microsoft Outlook**,
complete the provider consent flow, and choose which calendars appear in Planner.
Use **Refresh now** to pull updated events; each calendar has visibility,
privacy, and color controls. Multiple accounts are supported.

If a provider shows **Setup required**, configure its server OAuth credentials,
the shared token-encryption key, and callback URL first. Google sign-in alone
is not a Google Calendar connection. See the
[calendar integration guide](docs/calendar-integrations.md) for local and
hosted setup.

Connections import read-only events into Planner. Provider writes, automatic
background refresh, Apple/iCloud CalDAV, and ICS import/export are not implemented.

## Local setup

Requires Node **24.x** (`>=24.0.0 <25`), npm, and a Supabase project.
`.nvmrc` selects Node 24 when using nvm.

```bash
git clone https://github.com/Bryan803/remy-journal-tracker.git
cd remy-journal-tracker
nvm use
node --version
npm ci
cp .env.example .env.local
```

Set these values in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Follow [Supabase setup](docs/supabase-setup.md) and
[private storage setup](docs/supabase-storage-setup.md) to configure the database,
authentication, and journal image bucket. Apply the timestamped migrations in
`supabase/migrations/` in order; those files are the schema source of truth.
Optional calendar variables are documented in `.env.example` and the
[calendar integration guide](docs/calendar-integrations.md).

```bash
npm run dev
```

Open <http://localhost:3000>. Keep `.env.local`, `.env.e2e.local`, OAuth secrets,
and saved browser sessions out of version control.

## Main routes

| Route | Purpose |
| --- | --- |
| `/` | Home, selected-date progress, and day tasks |
| `/habits` | Habit directory and management |
| `/tasks` | Task backlog and file import/export |
| `/tasks/history` | Deleted, moved, and completed task history |
| `/planner` | Day/Week schedule and daily logs |
| `/journal` | Journal search and entries |
| `/notes` | Notes and reminders |
| `/stats` | Statistics and scoped habit entry logs |
| `/settings` | Time zone, themes, privacy, and settings links |
| `/settings/planner` | External calendar accounts and daily-log templates |
| `/settings/data` | YAML backup/restore and legacy data exports/import |

## Backup and restore

In **Settings → Data management**, choose sections under **Full backup** and
select **Download YAML backup**. Private items can be included only while
Private is unlocked.

For restore, choose a YAML file, review section counts, and select a mode:

- **Merge:** insert new IDs and skip existing IDs.
- **Replace:** apply edits and remove omitted rows after successful writes.
  Requires typing the section name and downloads a safety backup first.

Imports report errors per section and preserve successful chunks. They are not
one transaction for the entire file. YAML includes attachment metadata and
storage paths, not image bytes; it excludes calendar connections and the Private
PIN. Image objects must already belong to the restoring account, so this is
not a standalone image archive or a cross-account storage transfer.

## Development and verification

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Build for production using Webpack |
| `npm start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Check TypeScript |
| `npm run test:run` | Run unit tests once |
| `npm test` / `npm run test:ui` | Watch tests / open the Vitest UI |
| `npm run test:e2e` / `npm run test:e2e:ui` | Run Playwright / open its UI |
| `npm run audit:prod` | Audit production dependencies |
| `npm run verify` | Lint, typecheck, unit tests, build, and production audit |

Verification on 2026-10-01 passed **85 unit files / 465 tests**, TypeScript,
production build, and the production audit with zero vulnerabilities. Lint has
one existing login-navigation warning; some component tests emit React `act`
warnings. These checks do not establish authenticated browser coverage.

Playwright runs public desktop/mobile checks by default. Add the dedicated
account credentials in [E2E testing](docs/e2e-testing.md) to include signed-in
journeys. CI runs quality and public browser checks on PRs and main; authenticated
CI requires a manual workflow dispatch.

## Code layout

- `src/app/`: routes and page loading.
- `src/actions/`: authenticated server actions.
- `src/components/`: feature UI and shared controls.
- `src/lib/`: habit, calendar, planner, statistics, storage, and backup logic.
- `src/types/`: application and database types.
- `supabase/migrations/`: schema, constraints, RLS, and RPC migrations.
- `tests/unit/` and `tests/e2e/`: Vitest and Playwright coverage.
- `proxy.ts`: session refresh and route protection.

## Documentation

- [Supabase setup](docs/supabase-setup.md)
- [Journal storage setup](docs/supabase-storage-setup.md)
- [Schema overview](docs/schema.md)
- [External calendar setup](docs/calendar-integrations.md)
- [E2E testing](docs/e2e-testing.md)
- [Deployment](docs/deployment.md)
- [Production security](docs/production-security.md)
