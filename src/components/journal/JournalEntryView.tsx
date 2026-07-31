import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import type { JournalAttachment, JournalEntry } from '@/types/database';
import { MarkdownContent } from './MarkdownContent';
import { JournalAttachmentGallery } from './JournalAttachmentGallery';

interface JournalEntryViewProps {
  entry: JournalEntry;
  attachments: JournalAttachment[];
}

export function JournalEntryView({
  entry,
  attachments,
}: JournalEntryViewProps) {
  const formattedDate = format(
    parseISO(entry.entry_date),
    'EEEE, MMMM d, yyyy'
  );
  const updatedAt = format(parseISO(entry.updated_at), 'h:mm a');

  return (
    <article className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#92764c]">Journal entry</p>
          <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
            {formattedDate}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Last updated: {updatedAt}
          </p>
        </div>
        <Link
          href={`/journal/${entry.entry_date}/edit`}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#356859] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#294f43] dark:bg-[#78a897] dark:hover:bg-[#629181]"
        >
          <EditIcon className="h-4 w-4" />
          Edit Entry
        </Link>
      </header>

      <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-9">
        {entry.content_markdown ? (
          <MarkdownContent source={entry.content_markdown} />
        ) : (
          <p className="italic text-[var(--muted-foreground)]">
            This entry is empty.
          </p>
        )}
      </div>

      <JournalAttachmentGallery attachments={attachments} />
    </article>
  );
}

function EditIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 13H9v-2.828l6.586-6.586z"
      />
    </svg>
  );
}
