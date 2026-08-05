# Database Setup Verification Guide

This guide helps you verify that your Supabase database is correctly configured for the Remy habit tracker.

## Quick Verification Checklist

Run these checks in your Supabase Dashboard to ensure everything is set up correctly.

---

## Step 1: Verify All Tables Exist

**Location**: Supabase Dashboard → Database → Tables

You should see these **6 tables**:

- [ ] `profiles`
- [ ] `categories`
- [ ] `habits`
- [ ] `habit_completions`
- [ ] `journal_entries`
- [ ] `journal_attachments`

**If any are missing**: Go to SQL Editor and run `supabase/migrations/20260131180229_initial_schema.sql`

---

## Step 2: Verify Trigger Function Exists

**Location**: Supabase Dashboard → Database → Functions

Look for this function:

- [ ] `handle_new_user` - Type: `plpgsql`, Returns: `trigger`

**To verify it via SQL**:

1. Go to **SQL Editor** → **New query**
2. Run this query:

```sql
SELECT
    proname as function_name,
    pg_get_functiondef(oid) as function_definition
FROM pg_proc
WHERE proname = 'handle_new_user';
```

**Expected result**: Should return 1 row with the function definition.

**If not found**: Re-run the migration SQL from `supabase/migrations/20260131180229_initial_schema.sql`

---

## Step 3: Verify Trigger is Attached to auth.users

**Location**: Supabase Dashboard → Database → (Cannot view auth schema triggers in UI)

**Verify via SQL**:

1. Go to **SQL Editor** → **New query**
2. Run this query:

```sql
SELECT
    tgname as trigger_name,
    tgrelid::regclass as table_name,
    tgenabled as enabled,
    proname as function_name
FROM pg_trigger
JOIN pg_proc ON pg_trigger.tgfoid = pg_proc.oid
WHERE tgname = 'on_auth_user_created';
```

**Expected result**:

```
trigger_name         | table_name | enabled | function_name
---------------------|------------|---------|---------------
on_auth_user_created | auth.users | O       | handle_new_user
```

(Note: `O` means "enabled in Origin mode" - this is correct)

**If not found**: Re-run the trigger creation part of the migration:

```sql
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION handle_new_user();
```

---

## Step 4: Verify Row Level Security (RLS) Policies

**Location**: Supabase Dashboard → Database → Tables → (select table) → Policies tab

Each table should have RLS **enabled** and show active policies:

### profiles table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own profile"
- [ ] Policy: "Users can update their own profile"

### categories table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own categories"
- [ ] Policy: "Users can insert their own categories"
- [ ] Policy: "Users can update their own categories"
- [ ] Policy: "Users can delete their own categories"

### habits table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own habits"
- [ ] Policy: "Users can insert their own habits"
- [ ] Policy: "Users can update their own habits"
- [ ] Policy: "Users can delete their own habits"

### habit_completions table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own completions"
- [ ] Policy: "Users can insert their own completions"
- [ ] Policy: "Users can update their own completions"
- [ ] Policy: "Users can delete their own completions"

### journal_entries table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own entries"
- [ ] Policy: "Users can insert their own entries"
- [ ] Policy: "Users can update their own entries"
- [ ] Policy: "Users can delete their own entries"

### journal_attachments table

- [ ] RLS enabled
- [ ] Policy: "Users can view their own attachments"
- [ ] Policy: "Users can insert their own attachments"
- [ ] Policy: "Users can update their own attachments"
- [ ] Policy: "Users can delete their own attachments"

---

## Step 5: Test Trigger Manually

If the trigger exists but you want to verify it works, you can test it manually:

**⚠️ WARNING**: This creates a test user in your auth system. Only do this in a development environment.

```sql
-- This will trigger the handle_new_user function
INSERT INTO auth.users (
    id,
    instance_id,
    email,
    encrypted_password,
    email_confirmed_at,
    created_at,
    updated_at,
    aud,
    role
) VALUES (
    gen_random_uuid(),
    '00000000-0000-0000-0000-000000000000',
    'test@example.com',
    crypt('testpassword123', gen_salt('bf')),
    now(),
    now(),
    now(),
    'authenticated',
    'authenticated'
);

-- Check if profile was auto-created
SELECT id, display_name, timezone, created_at
FROM profiles
WHERE id IN (
    SELECT id FROM auth.users WHERE email = 'test@example.com'
);
```

**Expected result**: Should return 1 row showing the auto-created profile.

**Clean up test user** (if you ran the test):

```sql
-- Delete test user (will cascade to profile)
DELETE FROM auth.users WHERE email = 'test@example.com';
```

---

## Step 6: Check Supabase Auth Logs

**Location**: Supabase Dashboard → Authentication → Logs

Look for recent failed sign-in attempts. The logs may show more detailed error messages than what appears in your application.

**Look for**:

- Timestamp matching your OAuth attempt
- Error message: "Database error saving new user"
- Any additional context or stack traces

---

## Common Issues and Solutions

### Issue: "Database error saving new user" during OAuth

**Possible Causes**:

1. **Trigger function not installed**
   - Solution: Re-run migration SQL, specifically the `CREATE FUNCTION` and `CREATE TRIGGER` sections

2. **RLS policy blocking INSERT on profiles**
   - Solution: The `handle_new_user` function runs with `SECURITY DEFINER`, so it should bypass RLS
   - Verify function definition includes `SECURITY DEFINER`

3. **Missing column or constraint violation**
   - Check migration includes all columns: `id`, `display_name`, `timezone`, `created_at`, `updated_at`
   - Verify `display_name` and `timezone` allow NULL or have defaults

4. **Function permissions issue**
   - Solution: Ensure function is owned by correct role
   - Run: `SELECT proname, proowner::regrole FROM pg_proc WHERE proname = 'handle_new_user';`

### Issue: Trigger exists but doesn't fire

**Debug Steps**:

1. Check trigger is enabled:

   ```sql
   SELECT tgname, tgenabled FROM pg_trigger WHERE tgname = 'on_auth_user_created';
   ```

   Should return `O` (enabled)

2. Check trigger timing:

   ```sql
   SELECT tgname,
          CASE tgtype & 2 WHEN 2 THEN 'BEFORE' ELSE 'AFTER' END as timing
   FROM pg_trigger
   WHERE tgname = 'on_auth_user_created';
   ```

   Should return `AFTER`

3. Check function has correct return type:
   ```sql
   SELECT proname, prorettype::regtype
   FROM pg_proc
   WHERE proname = 'handle_new_user';
   ```
   Should return `trigger`

---

## Verification Success Criteria

✅ **Database is correctly set up when**:

- [ ] All 6 tables exist
- [ ] `handle_new_user` function exists
- [ ] `on_auth_user_created` trigger exists and is enabled
- [ ] All RLS policies are active
- [ ] Manual trigger test creates profile successfully
- [ ] OAuth login succeeds without "Database error saving new user"

---

## After Verification

Once all checks pass:

1. **Test OAuth login**: Visit http://localhost:3000/login
2. **Sign in with Google**: Complete the OAuth flow
3. **Verify success**: Should redirect to home page (not /login)
4. **Check profile created**: Run `SELECT * FROM profiles WHERE id = auth.uid();` in SQL Editor while logged in

If login succeeds, you can proceed to:

- Creating the storage bucket for journal images
- Deploying to production

---

## Still Having Issues?

If all verifications pass but OAuth still fails:

1. Check Supabase project status (not paused)
2. Verify Google OAuth credentials are correct in Supabase
3. Check redirect URLs match exactly
4. Review Supabase Auth logs for detailed error messages
5. Try creating a new test user via Supabase Dashboard → Authentication → Users → "Add user"
6. If manual user creation works but OAuth doesn't, the issue is with OAuth configuration, not database

---

## Quick Fix: Re-apply Migration

If you're unsure about the state of your database, the safest approach is to re-run the migration:

1. Go to **SQL Editor** in Supabase Dashboard
2. Copy the entire contents of `supabase/migrations/20260131180229_initial_schema.sql`
3. Paste and click "Run"

**Note**: The migration uses `CREATE TABLE IF NOT EXISTS` and `CREATE OR REPLACE FUNCTION`, so it's safe to run multiple times. Existing data will not be lost.

---

**Last Updated**: 2026-02-09
