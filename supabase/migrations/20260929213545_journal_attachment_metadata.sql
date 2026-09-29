-- Applied as 20260929213545.
alter table public.journal_attachments
  add column original_filename text,
  add column entry_date date,
  add column mime_type text,
  add column file_size_bytes integer check (file_size_bytes >= 0);

update public.journal_attachments a
set entry_date = e.entry_date,
    original_filename = regexp_replace(regexp_replace(split_part(a.url, '?', 1), '^.*/', ''), '^[0-9]+_', '')
from public.journal_entries e where e.id = a.entry_id;

comment on column public.journal_attachments.original_filename is 'Untouched uploaded filename; legacy rows retain their sanitized basename.';
comment on column public.journal_attachments.entry_date is 'Entry date used to organize journal image storage paths.';
-- Existing storage policies already authorize the first folder = auth.uid(), including nested dates.
