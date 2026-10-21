# Supabase Setup Guide — re;my

This guide covers database, authentication, and storage setup for re;my.
External calendar connections use separate OAuth configuration described in
[calendar integrations](calendar-integrations.md).

## Prerequisites

- A Google Cloud Platform account (for Google OAuth)
- Basic understanding of SQL and database migrations

## Step 1: Create Supabase Project

1. Go to [https://app.supabase.com](https://app.supabase.com)
2. Click "New Project"
3. Fill in project details:
   - **Project name**: `ramy-habit-tracker` (or your preferred name)
   - **Database Password**: Generate a strong password and save it securely
   - **Region**: Choose the region closest to your users
   - **Pricing Plan**: Free tier is sufficient for MVP
4. Click "Create new project"
5. Wait 2-3 minutes for project provisioning

## Step 2: Get Supabase Credentials

1. In your Supabase project dashboard, go to **Settings** → **API**
2. Copy these values:
   - **Project URL**: Starts with `https://xxxxx.supabase.co`
   - **anon public key**: Long string starting with `eyJ...`

3. Create a `.env.local` file in your project root:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

**Important**: Never commit `.env.local` to git. It's already in `.gitignore`.

## Step 3: Apply Database Migrations

1. Inspect the target project's migration history before making changes.
2. Apply every file in `supabase/migrations/` exactly once, in filename order.
   For a linked project, prefer `npx supabase db push`; otherwise run the files
   in timestamp order from the Supabase SQL Editor.
3. Never blindly re-run the initial migration against an existing project.
   Reconcile its recorded migration history first.
4. Verify tables were created:
   - Go to **Database** → **Tables**
   - Verify the tables listed in the [schema overview](schema.md), including
     dated task states, backlog/history, quotes, and all Planner and external
     calendar tables. The original core tables alone are not a complete setup.

5. Verify Row Level Security (RLS) is enabled:
   - Each table should show "RLS enabled" badge
   - Click into any table → **Policies** tab to see the defined policies

6. Verify trigger was created:
   - Go to **Database** → **Functions**
   - You should see `handle_new_user` function
   - This function auto-creates a profile when a user signs up

## Step 4: Configure Google OAuth

### A. Set up Google Cloud Console

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a new project or select an existing one
3. Navigate to **APIs & Services** → **Credentials**
4. Click **Create Credentials** → **OAuth client ID**
5. If prompted, configure the OAuth consent screen:
   - **User Type**: External
   - **App name**: Ramy Habit Tracker
   - **User support email**: Your email
   - **Developer contact**: Your email
   - Add scopes: `email`, `profile`, `openid`
   - Add test users (your email) if in development
6. Back in Credentials, click **Create Credentials** → **OAuth client ID**
7. Select **Application type**: Web application
8. **Name**: Ramy - Supabase Auth
9. **Authorized redirect URIs**: Add your Supabase callback URL:
   ```
   https://your-project-id.supabase.co/auth/v1/callback
   ```
   Replace `your-project-id` with your actual Supabase project ID

10. Click **Create**
11. Copy the **Client ID** and **Client Secret** (you'll need these in the next step)

### B. Configure Supabase Auth

1. In Supabase dashboard, go to **Authentication** → **Providers**
2. Find **Google** in the provider list
3. Toggle **Enable Google provider** to ON
4. Fill in:
   - **Client ID**: Paste from Google Cloud Console
   - **Client Secret**: Paste from Google Cloud Console
5. Under **Authorized Redirect URIs**, verify it shows:
   ```
   https://your-project-id.supabase.co/auth/v1/callback
   ```
6. Click **Save**

### C. Add Site URL and Redirect URLs

1. Still in **Authentication** settings, scroll to **URL Configuration**
2. Set **Site URL**: `http://localhost:3000` (for development)
   - For production, change this to your deployed URL (e.g., `https://ramy.example.com`)
3. Under **Redirect URLs**, add:
   ```
   http://localhost:3000/auth/callback
   ```
   - For production, also add: `https://ramy.example.com/auth/callback`
4. Click **Save**

## Step 5: Verify Authentication Setup

1. Start your Next.js development server:
   ```bash
   npm run dev
   ```

2. Navigate to `http://localhost:3000/login`

3. You should see the login page with a "Continue with Google" button

4. Click the button and verify:
   - You're redirected to Google's login page
   - After signing in, you're redirected back to your app at `http://localhost:3000/`
   - The middleware creates a session cookie

5. Verify profile auto-creation:
   - Go to Supabase dashboard → **Database** → **Table Editor** → `profiles` table
   - You should see a new row with your user ID and display name from Google

## Step 6: Test Authentication Flow

### Test Login
```bash
# 1. Visit login page
open http://localhost:3000/login

# 2. Click "Continue with Google"
# 3. Sign in with your Google account
# 4. You should be redirected to http://localhost:3000/
```

### Test Protected Routes
```bash
# 1. Visit root (should work if logged in)
open http://localhost:3000/

# 2. Clear cookies (simulate logout)
# In browser DevTools: Application → Cookies → Delete all

# 3. Refresh page
# You should be redirected to /login
```

### Test Session Refresh
```bash
# 1. Stay logged in
# 2. Close browser completely
# 3. Reopen browser and visit http://localhost:3000/
# 4. You should still be logged in (session persisted)
```

## Troubleshooting

### Error: "Invalid redirect URL"
- Verify `NEXT_PUBLIC_SITE_URL` matches your callback URL in Google Cloud Console
- Check that redirect URL is added to Supabase **Authentication** → **URL Configuration**

### Error: "Access denied" from Google
- Verify you added yourself as a test user in Google Cloud Console
- Check OAuth consent screen is properly configured

### Profile not auto-created
- Check SQL editor for errors when running migration
- Verify trigger exists: **Database** → **Triggers** → `on_auth_user_created`
- Check Supabase logs: **Logs** → **Postgres Logs**

### Middleware redirect loop
- Check `.env.local` has correct `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Verify middleware matcher doesn't exclude `/login` and `/auth/callback`

### Build errors
- Run `npm run build` to check for TypeScript errors
- Verify all Supabase packages are installed: `npm list @supabase/supabase-js @supabase/ssr`

## Next Steps

After authentication is working:

1. **Test database access**: Try creating a habit or journal entry (once UI is built)
2. **Verify RLS policies**: Ensure users can only see their own data
3. **Set up file storage**: Configure Supabase Storage for journal images (Task 8)
4. **Configure production**: Update URLs for your deployed environment

## Production Deployment Checklist

Before deploying to production:

- [ ] Update `NEXT_PUBLIC_SITE_URL` to production domain
- [ ] Add production redirect URL to Google OAuth credentials
- [ ] Add production redirect URL to Supabase Auth settings
- [ ] Move Google OAuth consent screen from "Testing" to "Published"
- [ ] Set up database backups in Supabase dashboard
- [ ] Enable email rate limiting in Supabase Auth settings
- [ ] Review and test all RLS policies
- [ ] Set up monitoring and error tracking

## Reference Links

- [Supabase Auth Documentation](https://supabase.com/docs/guides/auth)
- [Supabase SSR Package](https://supabase.com/docs/guides/auth/server-side/nextjs)
- [Google OAuth Setup](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase RLS Guide](https://supabase.com/docs/guides/auth/row-level-security)

## Architecture Notes

This setup uses:
- **@supabase/ssr** for cookie-based session management in Next.js
- **Separate clients** for browser vs server contexts
- **Middleware** for automatic session refresh on every request
- **Row Level Security (RLS)** for data isolation (no application-layer checks needed)
- **Trigger-based profile creation** to ensure every user has a profile record
