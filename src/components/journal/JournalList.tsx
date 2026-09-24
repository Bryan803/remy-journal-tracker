'use client';

import { Select } from '@/components/ui/Select';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import type { JournalListItem } from '@/types/database';
import { getJournalEntries, type JournalSort } from '@/actions/journal';
import { getMarkdownPreview } from '@/lib/utils/markdown';
import { Card } from '@/components/ui';
import { Spinner } from '@/components/ui/Spinner';

interface JournalListProps { userId: string; initialEntries?: JournalListItem[]; }
type JournalView = 'grid' | 'list';
type JournalGrouping = 'none' | 'month' | 'year';
const ENTRIES_PER_PAGE = 10;

export function JournalList({ userId, initialEntries = [] }: JournalListProps) {
  const [entries, setEntries] = useState<JournalListItem[]>(initialEntries);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(initialEntries.length === ENTRIES_PER_PAGE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<JournalSort>('newest');
  const [grouping, setGrouping] = useState<JournalGrouping>('none');
  const [view, setView] = useState<JournalView>(() => typeof window === 'undefined' ? 'grid' : (window.localStorage.getItem('remy-journal-view') as JournalView) || 'grid');

  const loadPage = useCallback(async (nextPage: number, nextSearch = search, nextSort = sort) => {
    setLoading(true); setError(null);
    try {
      const result = await getJournalEntries(userId, ENTRIES_PER_PAGE, nextPage * ENTRIES_PER_PAGE, { search: nextSearch, sort: nextSort });
      if (result.error) { setError(result.error.message); return; }
      setEntries(result.data ?? []); setPage(nextPage); setHasMore((result.data?.length ?? 0) === ENTRIES_PER_PAGE);
    } catch { setError('Failed to load journal entries'); }
    finally { setLoading(false); }
  }, [search, sort, userId]);

  const updateView = (next: JournalView) => { setView(next); window.localStorage.setItem('remy-journal-view', next); };
  const visibleEntries = entries.filter((entry) => entry.content_markdown?.trim() || (entry.journal_attachments?.length ?? 0) > 0);
  const groups = visibleEntries.reduce<Record<string, JournalListItem[]>>((result, entry) => {
    const key = grouping === 'month' ? format(parseISO(entry.entry_date), 'MMMM yyyy') : grouping === 'year' ? format(parseISO(entry.entry_date), 'yyyy') : '';
    (result[key] ??= []).push(entry); return result;
  }, {});

  return <div className="space-y-5">
    <form className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void loadPage(0); }}>
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your journal" aria-label="Search your journal" className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
      <Select value={sort} onChange={(event) => { const next = event.target.value as JournalSort; setSort(next); void loadPage(0, search, next); }} aria-label="Sort journal entries" className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="recently_edited">Recently edited</option></Select>
      <Select value={grouping} onChange={(event) => setGrouping(event.target.value as JournalGrouping)} aria-label="Group journal entries" className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"><option value="none">No grouping</option><option value="month">Group by month</option><option value="year">Group by year</option></Select>
      <div className="flex rounded-xl border border-[var(--border)] p-1"><button type="button" onClick={() => updateView('grid')} aria-pressed={view === 'grid'} className={`rounded-lg px-3 py-1.5 text-sm ${view === 'grid' ? 'bg-[var(--secondary)] font-medium' : ''}`}>Grid</button><button type="button" onClick={() => updateView('list')} aria-pressed={view === 'list'} className={`rounded-lg px-3 py-1.5 text-sm ${view === 'list' ? 'bg-[var(--secondary)] font-medium' : ''}`}>List</button></div>
    </form>
    {error ? <Card className="py-8 text-center text-red-600 dark:text-red-400">{error}</Card> : visibleEntries.length === 0 ? <EmptyState search={search} /> : Object.entries(groups).map(([label, group]) => <section key={label || 'all'}><h2 className={label ? 'mb-3 text-sm font-semibold text-[var(--muted-foreground)]' : 'sr-only'}>{label || 'Entries'}</h2><div className={view === 'grid' ? 'grid gap-4 md:grid-cols-2' : 'space-y-3'}>{group.map((entry) => <EntryCard key={entry.id} entry={entry} view={view} />)}</div></section>)}
    <div className="flex items-center justify-between"><button onClick={() => void loadPage(page - 1)} disabled={loading || page === 0} className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-40">Previous</button><span className="text-sm text-[var(--muted-foreground)]">Page {page + 1}</span><button onClick={() => void loadPage(page + 1)} disabled={loading || !hasMore} className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-40">{loading && <Spinner size="sm" />}Next</button></div>
  </div>;
}

function EntryCard({ entry, view }: { entry: JournalListItem; view: JournalView }) { const preview = entry.content_markdown?.trim() ? getMarkdownPreview(entry.content_markdown, view === 'grid' ? 150 : 240) : 'Attachment-only entry'; return <Link href={`/journal/${entry.entry_date}`} className="block"><Card hover className={`cursor-pointer ${view === 'grid' ? 'h-full' : ''}`}><div className="flex items-start justify-between gap-4"><div className="min-w-0 flex-1"><div className="mb-2 flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f2e5c9] text-[#896a37] dark:bg-[#59482c] dark:text-[#f3d899]">{format(parseISO(entry.entry_date), 'd')}</span><span className="text-sm font-semibold text-[var(--card-foreground)]">{format(parseISO(entry.entry_date), 'EEEE, MMMM d, yyyy')}</span></div><p className={`text-sm leading-6 text-[var(--muted-foreground)] ${view === 'grid' ? 'line-clamp-3' : 'line-clamp-2'}`}>{preview}</p></div><span aria-hidden className="text-[#9aae9f]">›</span></div></Card></Link>; }
function EmptyState({ search }: { search: string }) { return <Card className="py-12 text-center"><h3 className="text-lg font-medium">{search ? 'No matching entries' : 'No journal entries yet'}</h3><p className="mt-2 text-sm text-[var(--muted-foreground)]">{search ? 'Try a different search.' : 'Start writing your first journal entry today.'}</p>{!search && <Link href={`/journal/${format(new Date(), 'yyyy-MM-dd')}/edit`} className="mt-6 inline-flex rounded-xl bg-[#356859] px-4 py-2 text-sm font-medium text-white">Write today&apos;s entry</Link>}</Card>; }
