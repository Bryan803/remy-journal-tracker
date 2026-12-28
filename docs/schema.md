# Database Schema Documentation

## Overview

re;my uses PostgreSQL via Supabase. All user-data tables use UUID primary keys and Row Level Security (RLS) for user data isolation.

The timestamped SQL files in `supabase/migrations/` are the schema source of
truth. This document summarizes the application model; TypeScript shapes are
in `src/types/database.ts` and `src/types/planner.ts`.

## Tables

### profiles

Extended user profile information that references Supabase's `auth.users` table.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, FK → auth.users(id) | User ID from Supabase Auth |
| display_name | TEXT | nullable | User's display name |
| avatar_url | TEXT | nullable | URL to user's avatar image |
| timezone | TEXT | NOT NULL, default 'UTC' | User's timezone for date calculations |
| calendar_failure_threshold | SMALLINT | NOT NULL, default 65, range 1–100 | Completion calendar color threshold |
| planner_work_start | TIME | NOT NULL, default '07:00', 5-minute mark | Start of the daily Planner working window |
| planner_work_end | TIME | NOT NULL, default '22:00', 5-minute mark, after start | End of the daily Planner working window |
| planner_auto_resolve | BOOLEAN | NOT NULL, default FALSE | Move tasks and habits out of clashing events automatically |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Profile creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, default NOW() | Last update timestamp |

**Auto-created**: A profile is automatically created via trigger when a new user signs up through Supabase Auth.

### categories

User-defined categories for organizing habits.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Category ID |
| user_id | UUID | NOT NULL, FK → auth.users(id) | Owner of the category |
| name | TEXT | NOT NULL | Category name |
| color | TEXT | NOT NULL | Hex color code for UI display |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Creation timestamp |

**Constraints**:
- UNIQUE(user_id, name) - Each user can only have one category with a given name

### habits

Main habits table with type, schedule configuration, and target values.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Habit ID |
| user_id | UUID | NOT NULL, FK → auth.users(id) | Habit owner |
| category_id | UUID | nullable, FK → categories(id) | Optional category assignment |
| name | TEXT | NOT NULL | Habit name |
| description | TEXT | nullable | Optional habit description |
| type | habit_type | NOT NULL | `yes_no`, `tracker`, `count`, `timed`, `time`, or `input` |
| target_value | NUMERIC(12,2) | nullable | Numeric target; widened for decimal values |
| target_unit | TEXT | nullable | Unit label (e.g., "glasses", "minutes") |
| increment_step | INTEGER | nullable, range 1–10000 | Count button step; null uses 1 |
| target_time | TIME | nullable | Clock-time habit target |
| tracker_mode | TEXT | NOT NULL, default 'choice' | `choice` or signed `number` mode |
| tracker_positive_label | TEXT | NOT NULL, default 'Yes' | Positive choice label |
| tracker_negative_label | TEXT | NOT NULL, default 'No' | Negative choice label |
| schedule_type | schedule_type | NOT NULL, default 'daily' | Schedule type (see below) |
| schedule_config | JSONB | NOT NULL, default '{}' | Schedule configuration (see below) |
| allow_over_target | BOOLEAN | NOT NULL, default FALSE | When true, `count` and `times_per_week` habits keep counting past `target_value` and show the overflow instead of capping at the target |
| carry_over | BOOLEAN | NOT NULL, default FALSE | `specific_days` and `every_x_days` only (the server forces FALSE otherwise). A missed scheduled day stays on Home until it is ticked or the next scheduled day arrives |
| is_active | BOOLEAN | NOT NULL, default TRUE | FALSE while the habit is archived: hidden from lists, the planner, reminders, and statistics, with its history kept |
| is_private | BOOLEAN | NOT NULL, default FALSE | Private visibility flag |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, default NOW() | Last update timestamp |

**Indexes**:
- `idx_habits_user_active` on (user_id, is_active) - Fast active habit queries
- `idx_habits_category` on (category_id) - Category filtering

### habit_completions

Daily completion records for habits.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Completion ID |
| habit_id | UUID | NOT NULL, FK → habits(id) | Associated habit |
| completed_date | DATE | NOT NULL | Date of completion |
| completed | BOOLEAN | NOT NULL, default FALSE | Whether completed |
| value | NUMERIC | nullable | Count, signed tracker, or timed value (seconds for timed) |
| input_text | TEXT | nullable | Text input for input-type habits |
| input_image_url | TEXT | nullable | Image URL for input-type habits |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Record creation timestamp |
| submitted_at | TIMESTAMPTZ | NOT NULL, default NOW() | Latest time progress was submitted |
| completed_at | TIMESTAMPTZ | nullable | Latest time the completion reached its target |
| completed_time | TIME | nullable | Clock time recorded for a `time` habit |
| tracker_response | BOOLEAN | nullable | Choice-tracker answer, independent of scoring |
| note | TEXT | nullable, maximum 600 characters | Per-date entry note |
| completed_late | BOOLEAN | NOT NULL, default FALSE | TRUE when a missed day is ticked later through carry-over. Counts as completed but not toward streaks |

**Constraints**:
- UNIQUE(habit_id, completed_date) - One completion record per habit per day

**Indexes**:
- `idx_habit_completions_habit_date` on (habit_id, completed_date DESC) - Efficient date range queries

### day_tasks

One-off tasks assigned to a specific calendar date.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Day task ID |
| user_id | UUID | NOT NULL, FK → auth.users(id) | Task owner |
| name | TEXT | NOT NULL | Task name |
| task_date | DATE | NOT NULL | Date the task appears on Home |
| type | day_task_type | NOT NULL | `time`, `track`, or `yes_no` |
| target_value | NUMERIC(12,2) | nullable, > 0 when tracking | Numeric tracking target |
| target_unit | TEXT | nullable | Display unit for tracked tasks |
| current_value | NUMERIC(12,2) | nullable, default 0 when tracking | Saved numeric progress |
| completed_time | TIME | nullable | Clock time recorded for a `time` task |
| submitted_at | TIMESTAMPTZ | nullable | Latest progress submission |
| completed_at | TIMESTAMPTZ | nullable | Latest time the target was reached |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, default NOW() | Last update timestamp |

**Index**: `idx_day_tasks_user_date` on (user_id, task_date, created_at).

### journal_entries

Daily journal entries with markdown content.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Entry ID |
| user_id | UUID | NOT NULL, FK → auth.users(id) | Journal owner |
| entry_date | DATE | NOT NULL | Date of journal entry |
| content_markdown | TEXT | nullable | Markdown-formatted content |
| is_private | BOOLEAN | NOT NULL, default FALSE | Private visibility flag |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, default NOW() | Last update timestamp |

**Constraints**:
- UNIQUE(user_id, entry_date) - One journal entry per user per day

**Indexes**:
- `idx_journal_entries_user_date` on (user_id, entry_date DESC) - Efficient date-based queries

### journal_attachments

Images and links attached to journal entries.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default uuid_generate_v4() | Attachment ID |
| entry_id | UUID | NOT NULL, FK → journal_entries(id) | Associated journal entry |
| type | attachment_type | NOT NULL | Attachment type: image or link |
| url | TEXT | NOT NULL | Private image storage path or external link |
| caption | TEXT | nullable | Optional caption/description |
| position | INTEGER | NOT NULL, default 0 | Display order position |
| original_filename | TEXT | nullable | Original uploaded filename |
| entry_date | DATE | nullable | Date used for image organization |
| mime_type | TEXT | nullable | Stored image MIME type |
| file_size_bytes | INTEGER | nullable, >= 0 | Stored image size |
| created_at | TIMESTAMPTZ | NOT NULL, default NOW() | Creation timestamp |

**Indexes**:
- `idx_journal_attachments_entry_position` on (entry_id, position) - Ordered attachment queries

New journal images use `{user_id}/{entry_date}/{date}_{name}_{suffix}.{ext}`
paths in the private `journal-images` bucket. Legacy paths remain supported;
signed URLs are generated for viewing.

### Other application tables

| Table | Purpose |
| --- | --- |
| `day_task_assignment_events` | Effective-date assignment history; older assignments are not fabricated |
| `day_task_states` | Unique `(task_id, state_date)` snapshots with decimal progress, timestamps, and an optional 600-character note |
| `tasks` | Undated backlog with rank, manual-order flag, and optional effort from 1 to 5 |
| `task_history` | Deleted/moved task snapshots; owners can read/delete, while triggers and RPCs control writes and restoration |
| `notes` | Regular/reminder notes with pinned, completed, dismissed, and private flags |
| `quotes` | Enabled/disabled quote excerpts, optional author/source, maximum 600 characters |
| `journal_templates` | User-owned Markdown templates with favorite/default flags; one default per user |
| `privacy_settings` | Hashed PIN, unlock duration, and failed-attempt lockout state |

Completed task history is derived from saved day-task states rather than a
`completed` action in `task_history`. Deleted/moved snapshots are retained for
30 days; the applied history-state-fix migration schedules nightly expiry via
`pg_cron`, and the history loader also purges the caller's expired rows.

### Planner tables

Migration `20260825101319_planner_v1.sql` adds the owner-scoped Planner model:

| Table | Purpose |
|-------|---------|
| `planner_calendars` | Named, ordered calendars with approved color tokens, visibility, default, and privacy state |
| `planner_events` | Profile-local timed/all-day events, recurrence JSON, recurrence query boundary, and reminder offsets |
| `planner_event_exceptions` | Cancelled or overridden recurrence dates, including an indexed moved date |
| `planner_blocks` | Independent day-task work sessions and recurring habit time preferences |
| `planner_block_exceptions` | Date-isolated moved, resized, and skipped habit-block occurrences |
| `planner_log_templates` | Reusable ordered typed-field definitions |
| `planner_log_weekday_defaults` | One template choice per user and weekday |
| `planner_day_logs` | One per-date log with an immutable template snapshot, typed JSON values, and privacy state |

Planner `DATE` and `TIME` columns are profile-local wall values. Recurrence expands over date keys before times are attached, so changing a profile timezone does not move an 08:00 event. Supported recurrence frequencies are daily, weekly, monthly, and yearly; hourly and smaller units are intentionally excluded.

Migration `20261208095243_planner_five_minute_durations.sql` relaxes the block and event duration checks to 5-minute steps with a 5-minute minimum. Migration `20261208104539_planner_working_hours.sql` adds the `profiles.planner_*` working-hours and auto-resolve columns. Migration `20261208165427_planner_keep_in_place.sql` adds `planner_block_exceptions.keep_in_place`, which pins an occurrence so auto-resolve does not move it again.

Migration `20261228120000_planner_block_modes.sql` adds non-null boolean
`planner_blocks.is_all_day` and `is_one_off`, both defaulting to false. All-day
blocks store `start_time = '00:00'` and `duration_minutes = 1440`; a check
constraint enforces that shape for both habit and task blocks. One-off blocks
must have `source_type = 'habit'` (the existing source constraint requires a
habit reference). Existing rows retain their values and timestamps. Older
clients can omit both columns, and older backups restore them as false.

Every Planner table has RLS enabled and a direct `user_id`. Child-table insert/update policies also verify ownership through their calendar, event, block, task, habit, or template foreign key. API roles cannot execute the default-selection and seed trigger helpers. A public `Personal` calendar and customizable `Daily log` template are seeded for existing users and after future profile creation.

Migrations `20260825121051_planner_external_calendars.sql`, `20260825121148_planner_external_events_connection_index.sql`, and `20260825121948_planner_external_event_urls.sql` add and harden the read-only external calendar cache:

| Table | Purpose |
|-------|---------|
| `planner_external_connections` | Owner-scoped Google/Microsoft account metadata and application-encrypted OAuth credentials |
| `planner_external_calendars` | Discovered remote calendars with local visibility, privacy, and color preferences |
| `planner_external_events` | Bounded cache of provider-expanded timed and all-day occurrences |

The application encrypts access and refresh tokens with AES-256-GCM before database writes. Client-facing loaders select only safe connection metadata, and Planner backup exports intentionally omit token ciphertext. External events are read-only and use provider calendar-view APIs, so recurring-series expansion remains owned by Google or Microsoft. All three tables use owner RLS, ownership checks across foreign keys, authenticated CRUD grants, no anonymous grants, and bounded range indexes.

## Enums

### habit_type

- `yes_no` - Simple checkbox habit (completed or not)
- `tracker` - Neutral choice or signed-number log
- `count` - Count-based habit (e.g., "8 glasses of water")
- `timed` - Duration-based habit (e.g., "30 minutes of meditation")
- `input` - Text or image input habit (e.g., gratitude journal)
- `time` - Clock-time entry (e.g., record when you woke up)

### schedule_type

- `daily` - Habit is due every day
- `specific_days` - Habit is due on specific days of the week
- `times_per_week` - Habit should be completed X times per week (flexible days)
- `every_x_days` - Habit is due every X days from a start date

### attachment_type

- `image` - Image attachment (uploaded to Supabase Storage)
- `link` - External URL link

### day_task_type

- `time` - One-off task that records a clock time, such as wake-up time
- `track` - Numeric one-off task with a user-facing unit
- `yes_no` - One-off completion task

## schedule_config JSONB Structure

The `schedule_config` column in the `habits` table stores schedule-specific configuration as JSONB. The structure varies based on `schedule_type`:

### daily

No configuration needed - empty object.

```json
{}
```

### specific_days

Specifies which days of the week the habit is due.

```json
{
  "days": [0, 1, 2, 3, 4, 5, 6]
}
```

- `days`: Array of integers (0-6) where 0 = Sunday, 6 = Saturday
- Example: `[1, 3, 5]` = Monday, Wednesday, Friday

### times_per_week

Specifies how many times per week the habit should be completed (flexible days).

```json
{
  "times": 3
}
```

- `times`: Integer (1-7) representing target completions per week
- Example: `{ "times": 5 }` = complete 5 times per week on any days

### every_x_days

Specifies a recurring interval starting from a specific date.

```json
{
  "interval": 7,
  "start_date": "2024-01-01"
}
```

- `interval`: Number of days between occurrences
- `start_date`: ISO date string (YYYY-MM-DD) for the first occurrence
- Example: `{ "interval": 3, "start_date": "2024-01-01" }` = every 3 days starting Jan 1, 2024

### Home visibility

`times_per_week` habits are hidden from Home once the weekly quota is met; Home shows "Weekly goals already met." when nothing else is due.

## Row Level Security (RLS)

All tables have RLS enabled with policies ensuring users can only access their own data:

### Standard Policies

Owner-scoped policies for permitted operations enforce:

```sql
auth.uid() = user_id
```

Policies target `authenticated`; anonymous access is removed. Allowed
operations vary by table: for example, `task_history` has owner SELECT/DELETE
policies and no direct INSERT/UPDATE grants. Restricted RPCs validate ownership
and use hardened search paths.

### Foreign Key Policies

For tables without direct `user_id` columns (habit_completions, journal_attachments), policies check ownership through joins:

```sql
EXISTS (
  SELECT 1 FROM parent_table
  WHERE parent_table.id = child_table.parent_id
  AND parent_table.user_id = auth.uid()
)
```

This ensures:
- Users can only view/modify their own profiles, categories, habits, and journal entries
- Users can only view/modify completions for their own habits
- Users can only view/modify attachments for their own journal entries

Some owner-scoped rows also check the parent they reference on write: a habit's
category (when set) and an assignment event's day task must belong to the same
user.

## Triggers

### Auto-update updated_at

The `update_updated_at_column()` function automatically updates the `updated_at` timestamp on UPDATE operations for:
- profiles
- habits
- day_tasks
- journal_entries

### Auto-create Profile

The `handle_new_user()` function creates a profile entry when a new user signs up through Supabase Auth, initializing:
- `id` from auth.users
- `display_name` from user metadata (full_name) or email
- `timezone` to 'UTC'

## Relationships

```
auth.users (Supabase Auth)
├── profiles (1:1)
├── categories (1:many)
├── habits (1:many)
│   └── habit_completions (1:many)
└── journal_entries (1:many)
    └── journal_attachments (1:many)

categories
└── habits (1:many, nullable FK)
```

## Data Integrity

### Cascade Deletes

- Deleting a user → cascades to all user-owned data (profiles, categories, habits, journal entries)
- Deleting a habit → cascades to all completions
- Deleting a journal entry → cascades to all attachments
- Deleting a category → sets habit.category_id to NULL (soft reference)

### Unique Constraints

- One profile per user (id = auth.users.id)
- One category name per user
- One journal entry per user per day
- One completion record per habit per day
