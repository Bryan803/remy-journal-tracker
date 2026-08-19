# Database Setup Verification Guide

Use these checks to verify a Remy Supabase project without changing data.

## 1. Check migration history first

For a linked project, compare local and remote history:

```bash
npx supabase migration list
```

The repository currently contains 16 timestamped files in
`supabase/migrations/`. Investigate any mismatch before applying or repairing a
migration. Do not blindly re-run the initial schema on an existing project.

## 2. Verify all application tables

Run this in the Supabase SQL Editor:

```sql
select tablename
from pg_tables
where schemaname = 'public'
order by tablename;
```

The 11 application tables are:

- `profiles`
- `categories`
- `habits`
- `habit_completions`
- `day_tasks`
- `day_task_assignment_events`
- `journal_entries`
- `journal_attachments`
- `journal_templates`
- `notes`
- `privacy_settings`

## 3. Verify Row Level Security

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

Every application table above must report `rowsecurity = true`. Review active
policies with:

```sql
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

Use two test accounts to confirm that one account cannot read, update, delete,
export, or sign URLs for another account's records or storage objects.

## 4. Verify signup automation

```sql
select
  trigger_name,
  event_object_schema,
  event_object_table,
  action_statement
from information_schema.triggers
where trigger_name = 'on_auth_user_created';
```

The trigger should be attached to `auth.users` and call `handle_new_user()`.
Confirm a newly created test user receives a matching `profiles` row.

## 5. Verify private journal storage

- The `journal-images` bucket exists and is private.
- Authenticated users can select, insert, update, and delete only objects in
  their own folder.
- `journal_attachments.storage_path` stores an object path, never a public or
  signed URL.

## 6. Verify authentication and release behavior

- Google OAuth returns to `/auth/callback` on an allowlisted origin.
- Authenticated pages survive a reload.
- Uploading, viewing, downloading, and deleting a journal image works.
- Public and authenticated Playwright suites pass against the intended target.

If a check fails, identify the specific missing migration, policy, function, or
configuration before applying a fix. Prefer a reviewed forward migration over
editing or repeatedly executing historical migrations.

**Last updated:** 2026-08-18
