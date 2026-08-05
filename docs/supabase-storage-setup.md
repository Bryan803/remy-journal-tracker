# Private Journal Storage

Remy stores journal and input-habit images in the private `journal-images`
bucket. Database records store an object path such as
`<user-id>/<filename>.png`; the browser requests a short-lived signed URL only
when it needs to display the image.

## Provisioning

Apply the repository migrations to the target Supabase project. Migration
`20260730032341_private_journal_storage.sql` creates or updates the bucket with a 5 MiB
limit, allows JPEG, PNG, and WebP files, makes the bucket private, converts
legacy public URLs to object paths, and creates authenticated user-folder RLS
policies. Do not create storage policies manually in the dashboard.

The four policies allow an authenticated user to select, insert, update, and
delete objects only when the first path segment matches `auth.uid()`. There is
intentionally no public `SELECT` policy.

## Operating rules

- Keep the bucket private.
- Store object paths in `journal_attachments.url` and
  `habit_completions.input_image_url`, never public or signed URLs.
- Signed URLs are temporary display values; they must not be persisted or
  exported as a permanent access mechanism.
- Verify upload, display, and deletion with two distinct users after applying
  the migration.

## Verification query

```sql
select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'journal-images';

select policyname, cmd
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and policyname like 'journal images %'
order by policyname;
```
