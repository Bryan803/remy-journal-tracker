-- Make journal media private, reproducible, and user-scoped.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'journal-images',
  'journal-images',
  false,
  5242880,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Existing public URLs become object paths before public delivery is disabled.
update public.journal_attachments
set url = regexp_replace(
  url,
  '^https?://[^/]+/storage/v1/object/public/journal-images/(.+)$',
  E'\\1'
)
where url ~ '^https?://[^/]+/storage/v1/object/public/journal-images/.+$';

update public.habit_completions
set input_image_url = regexp_replace(
  input_image_url,
  '^https?://[^/]+/storage/v1/object/public/journal-images/(.+)$',
  E'\\1'
)
where input_image_url ~ '^https?://[^/]+/storage/v1/object/public/journal-images/.+$';

drop policy if exists "journal images: users can upload own files" on storage.objects;
drop policy if exists "journal images: users can view own files" on storage.objects;
drop policy if exists "journal images: users can update own files" on storage.objects;
drop policy if exists "journal images: users can delete own files" on storage.objects;
drop policy if exists "Users can upload to their own folder" on storage.objects;
drop policy if exists "Users can read their own images" on storage.objects;
drop policy if exists "Users can delete their own images" on storage.objects;
drop policy if exists "Public can read all images" on storage.objects;

create policy "journal images insert own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'journal-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "journal images select own folder"
on storage.objects for select to authenticated
using (
  bucket_id = 'journal-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "journal images update own folder"
on storage.objects for update to authenticated
using (
  bucket_id = 'journal-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'journal-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "journal images delete own folder"
on storage.objects for delete to authenticated
using (
  bucket_id = 'journal-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

alter function public.handle_new_user() set search_path = public;
alter function public.update_updated_at_column() set search_path = pg_catalog, public;
revoke execute on function public.handle_new_user() from anon, authenticated;
