# Production Security Checklist

## Supabase configuration

1. Inspect migration history, then apply every unapplied file in
   `supabase/migrations/` in filename order. Do not blindly re-run historical
   migrations against an existing database.
2. Confirm all 11 application tables have RLS enabled and that the private
   `journal-images` bucket has the four `journal images ... own folder`
   policies.
3. Enable leaked-password protection in Supabase Auth before launch.
4. Do not expose a Supabase service-role key to the browser or add it to any
   `NEXT_PUBLIC_` variable.

## Environment variables

Production requires only these browser-safe variables:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-or-anon-key
NEXT_PUBLIC_SITE_URL=https://your-production-domain.example
```

Keep test credentials, service keys, database passwords, and OAuth client
secrets in the hosting provider's secret store. They must never be committed.

## Google OAuth redirect allowlist

The login flow returns to `/auth/callback` at the current site origin. Add
only the exact development, preview, and production callback URLs that you
operate to both Google Cloud OAuth client's authorized redirect URIs and
Supabase Auth URL Configuration's redirect allowlist.

For example, use `https://app.example.com/auth/callback`, not a wildcard for
untrusted domains. Keep `https://<project-ref>.supabase.co/auth/v1/callback`
as the Google provider callback configured by Supabase.

## Release checks

- Sign in with Google from the production domain and reload an authenticated
  page.
- With two accounts, confirm one account cannot read, change, export, or sign
  the other's habits, journal entries, or storage objects.
- Upload, display, delete, and reload a journal image. The database should
  contain an object path, never a public or signed URL.
