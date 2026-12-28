# re;my — Habit tracker, journal, and planner

> A calm, private place to keep your habits, your plans, and the moments you
> want to remember — all in one app, on any device.

---

## Overview

**re;my** is a personal productivity web app that brings together the things
most people juggle across several apps:

- **Habits** — the routines you want to keep (drink water, read, meditate,
  wake up on time) and a gentle record of how they're going.
- **Tasks** — a quick-capture to-do list you can tick off, reorder, and schedule onto any day.
- **A planner** — a day/week calendar for events, task sessions, and habit time,
  with reminders.
- **A journal** — a quiet space to write, with Markdown, images, and reusable
  prompts.
- **Notes & reminders** — quick captures and nudges for later.
- **Statistics** — streaks, completion rates, and "how am I actually doing?"
  at a glance.

### What makes it nice to use

- **Everything in one home.** Open the app and today is right there: the habits
  you can log, the tasks due, and a calendar of your day — no switching apps.
- **Private by default.** Your data is yours. Each account only ever sees its
  own information, journal images live in private storage, and especially
  personal habits, entries, and notes can be hidden behind a PIN.
- **Three themes, carefully made.** Light (warm paper), dark, and a soft
  "peach blossom" theme — each one tuned so text stays readable and nothing
  looks like an afterthought.
- **Works on your phone.** Responsive layouts, bottom navigation, 44px tap
  targets, and installable as an app (PWA) with optional push reminders.
- **Gentle, not guilt-trippy.** Missed days aren't screaming red by default;
  you set your own "what counts as off-track" threshold.
- **Your data stays portable.** Export a full backup, or bring in an existing
  habit list — nothing is locked in.

### Who it's for

Anyone who wants a single, private, good-looking home for the small daily
practices and reflections that add up over time — without a subscription,
a social feed, or an app that nags.

> **Note:** re;my is a self-hosted app you run with your own free Supabase
> database. It isn't a hosted service you sign up for — see
> [Local setup](#local-setup) below to run your own copy.

---

## In detail

Built with **Next.js 16, React 19, TypeScript, Tailwind CSS 4, and Supabase**.
PostgreSQL Row Level Security scopes every row to its owner; journal images use
private storage with short-lived signed URLs.

### Features

- **Habits:** Yes/No, Count, Timed, Clock time, Input, and Tracker (choice or
  signed number). Daily, specific-weekday, weekly-quota, and interval schedules;
  categories, per-entry notes, decimal count inputs, and configurable button steps.
  Archiving hides a habit and keeps its history until you restore it.
- **Home and statistics:** selected-date editing, carried day tasks, completion
  calendars, streaks, rolling averages, range/scope filters, and full habit entry logs.
- **Breaks:** mark the viewed day as a break from Home, with Undo, or pick a date
  range. A completed habit still counts on a break or an off day; an unfinished
  one counts against you only when it is due.
- **Tasks:** quick-capture list with notes, checklist items, due dates,
  priority, tags, and touch drag reordering; scheduling links a task to a day
  task (completion stays in sync), plus a Home quick-add card, a "Tasks
  completed" statistic, and a 30-day history that labels completed, deleted, and
  moved tasks and restores deleted ones.
- **Planner:** Day/Week views with vertical or horizontal timelines, recurring
  events, all-day spans, task sessions, habit blocks, drag-and-drop, and daily
  logs with reusable typed templates. Any active habit can be planned, for one
  day or every day it is due; habit and task blocks can be all-day, and habit
  blocks stay visible on break days. In-app and push reminders offer preset and
  custom times, and skip finished tasks and habits (a met weekly goal too, unless
  the habit allows going over target). Overlapping items
  sit side by side; durations use 5-minute steps; three zoom levels; tasks and
  habits that clash with events can be moved (with Undo), or moved
  automatically within working hours when auto-resolve is on.
- **Journal and notes:** CodeMirror Markdown live preview, checklists, journal
  templates, autosave, image captions/reordering/downloads, and pinned or
  completed notes with reminders.
- **Personalization:** light, dark, and peach blossom themes, profile time zone,
  quote library, responsive navigation, and PIN-protected private items.
- **Data:** section-based YAML backup/restore, legacy habit JSON/CSV exports,
  task list TXT/Markdown/CSV exchange, and task-history JSON exchange.

### Design system

The whole app shares one visual language ("D skin"): colours come only from CSS
custom-property tokens defined per theme in `src/app/globals.css` (`:root`,
`.dark`, `.peach-blossom`), so every surface works in light, dark, and peach
blossom. Fraunces is used for page titles and the Home quote; Plus Jakarta Sans
everywhere else. One `Button` component covers five roles (primary, secondary,
ghost, danger, icon), destructive actions are confirmed in modals, inputs share
a single `.field-input` class, and targets meet 44px with visible focus rings
and ≥4.5:1 contrast in all three themes.

### Connect an external calendar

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

### Local setup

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

### Main routes

| Route | Purpose |
| --- | --- |
| `/` | Home, selected-date progress, and day tasks |
| `/habits` | Habit directory and management |
| `/habits/[id]` · `/habits/new` · `/habits/[id]/edit` | Habit detail, create, and edit |
| `/tasks` | Task list, scheduling, and file import/export |
| `/tasks/history` | Deleted, moved, and completed task history |
| `/day/[date]` | A single day: habits, tasks, reminders, and journal |
| `/planner` | Day/Week schedule and daily logs |
| `/journal` | Journal search and entries |
| `/journal/[date]` · `/journal/[date]/edit` | Read and edit a day's entry |
| `/notes` | Notes and reminders |
| `/private` | PIN-protected habits, entries, and notes |
| `/stats` | Statistics and scoped habit entry logs |
| `/settings` | Time zone, themes, privacy, and settings links |
| `/settings/planner` | Working hours, auto-resolve, external calendar accounts, and daily-log templates |
| `/settings/data` | YAML backup/restore and legacy data exports/import |
| `/login` · `/forgot-password` · `/reset-password` | Authentication |

### Backup and restore

In **Settings → Data management**, choose sections under **Full backup** and
select **Download YAML backup**. Private items can be included only while
Private is unlocked.

For restore, choose a YAML file, review section counts, and select a mode:

- **Merge:** insert new IDs and skip existing ones, including rows with the same
  name or date.
- **Replace:** apply edits and remove omitted rows after successful writes.
  Requires typing the section name and downloads a safety backup first.

Imports report errors per section and preserve successful chunks. They are not
one transaction for the entire file. YAML includes attachment metadata and
storage paths, not image bytes; it excludes calendar connections and the Private
PIN. Image objects must already belong to the restoring account, so this is
not a standalone image archive or a cross-account storage transfer.

### Development and verification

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

Some component tests emit React `act` warnings. `npm run verify` does not run
the browser tests, so it does not establish authenticated browser coverage.

Playwright runs public desktop/mobile checks by default. Add the dedicated
account credentials in [E2E testing](docs/e2e-testing.md) to include signed-in
journeys. CI runs quality and public browser checks on PRs and main; authenticated
CI requires a manual workflow dispatch.

### Code layout

- `src/app/`: routes and page loading.
- `src/actions/`: authenticated server actions.
- `src/components/`: feature UI and shared controls (`components/ui/` holds the
  shared `Button`, `Modal`, `Select`, and related primitives).
- `src/lib/`: habit, calendar, planner, statistics, storage, and backup logic.
- `src/types/`: application and database types.
- `supabase/migrations/`: schema, constraints, RLS, and RPC migrations.
- `tests/unit/` and `tests/e2e/`: Vitest and Playwright coverage.
- `proxy.ts`: session refresh and route protection.

### Documentation

- [Supabase setup](docs/supabase-setup.md)
- [Journal storage setup](docs/supabase-storage-setup.md)
- [Verify database setup](docs/verify-database-setup.md)
- [Schema overview](docs/schema.md)
- [External calendar setup](docs/calendar-integrations.md)
- [E2E testing](docs/e2e-testing.md)
- [Deployment](docs/deployment.md)
- [Production security](docs/production-security.md)
