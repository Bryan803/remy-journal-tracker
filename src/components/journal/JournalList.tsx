'use client';

import { useState, useCallback } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import type { JournalEntry } from '@/types/database';
import { getJournalEntries } from '@/actions/journal';
import { getMarkdownPreview } from '@/lib/utils/markdown';
import { Card } from '@/components/ui';
import { Spinner } from '@/components/ui/Spinner';

interface JournalListProps {
  userId: string;
  initialEntries?: JournalEntry[];
}

const ENTRIES_PER_PAGE = 10;

export function JournalList({ userId, initialEntries = [] }: JournalListProps) {
  const [entries, setEntries] = useState<JournalEntry[]>(initialEntries);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(
    initialEntries.length === ENTRIES_PER_PAGE
  );
  const [error, setError] = useState<string | null>(null);

  const loadEntries = useCallback(
    async (offset = 0) => {
      try {
        const result = await getJournalEntries(
          userId,
          ENTRIES_PER_PAGE,
          offset
        );
        if (result.error) {
          setError(result.error.message);
          return;
        }

        const newEntries = result.data ?? [];
        if (offset === 0) {
          setEntries(newEntries);
        } else {
          setEntries((prev) => [...prev, ...newEntries]);
        }
        setHasMore(newEntries.length === ENTRIES_PER_PAGE);
      } catch {
        setError('Failed to load journal entries');
      } finally {
        setIsLoadingMore(false);
      }
    },
    [userId]
  );

  const loadMore = () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    loadEntries(entries.length);
  };

  const getPreview = (content: string | null): string => {
    return getMarkdownPreview(content, 150);
  };

  if (error) {
    return (
      <Card className="text-center py-8">
        <p className="text-red-600 dark:text-red-400">{error}</p>
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card className="text-center py-12">
        <JournalIcon className="w-12 h-12 mx-auto text-gray-400 dark:text-gray-600 mb-4" />
        <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
          No journal entries yet
        </h3>
        <p className="text-gray-500 dark:text-gray-400 mb-6">
          Start writing your first journal entry today!
        </p>
        <Link
          href={`/journal/${format(new Date(), 'yyyy-MM-dd')}/edit`}
          className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
        >
          <PlusIcon className="w-5 h-5" />
          Write Today&apos;s Entry
        </Link>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {entries.map((entry) => (
        <Link
          key={entry.id}
          href={`/journal/${entry.entry_date}`}
          className="block"
        >
          <Card hover className="h-full cursor-pointer">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f2e5c9] text-[#896a37] dark:bg-[#59482c] dark:text-[#f3d899]">
                    <CalendarIcon className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-semibold text-[var(--card-foreground)]">
                    {format(parseISO(entry.entry_date), 'EEEE, MMMM d, yyyy')}
                  </span>
                </div>
                <p className="text-sm leading-6 text-[var(--muted-foreground)] line-clamp-3">
                  {getPreview(entry.content_markdown)}
                </p>
              </div>
              <ChevronRightIcon className="h-5 w-5 shrink-0 text-[#9aae9f]" />
            </div>
          </Card>
        </Link>
      ))}

      {hasMore && (
        <div className="text-center pt-4">
          <button
            onClick={loadMore}
            disabled={isLoadingMore}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50 transition-colors"
          >
            {isLoadingMore ? (
              <>
                <Spinner size="sm" />
                Loading...
              </>
            ) : (
              'Load More'
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function JournalIcon({ className }: { className?: string }) {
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
        strokeWidth={1.5}
        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
      />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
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
        d="M12 4v16m8-8H4"
      />
    </svg>
  );
}

function CalendarIcon({ className }: { className?: string }) {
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
        d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
      />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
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
        d="M9 5l7 7-7 7"
      />
    </svg>
  );
}
