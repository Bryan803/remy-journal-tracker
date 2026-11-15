'use client';

import { useId } from 'react';
import { editedLabel, excerpt, type NotesFilter } from '@/lib/notes/display';
import type { Note } from '@/types/database';
import { PinIcon, PlusIcon, SearchIcon } from './icons';
import { chipClass } from './NoteSheet';

const FILTERS: Array<{ value: NotesFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pinned', label: 'Pinned' },
  { value: 'recent', label: 'Recent' },
];

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

/** Search, filter chips and one-line rows (title, date, excerpt) in reading order: pinned, then most recent. */
export function NotesList({
  notes,
  totalCount,
  query,
  filter,
  selectedId,
  timeZone,
  todayKey,
  onQuery,
  onFilter,
  onOpen,
  onNew,
}: {
  notes: Note[];
  totalCount: number;
  query: string;
  filter: NotesFilter;
  selectedId: string | null;
  timeZone: string;
  todayKey: string;
  onQuery: (query: string) => void;
  onFilter: (filter: NotesFilter) => void;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="grid min-w-0 content-start gap-3">
      <h2 id={headingId} className="sr-only">Your notes</h2>
      <label className={`flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-[var(--muted-foreground)] focus-within:ring-2 focus-within:ring-[var(--ring)]`}>
        <SearchIcon />
        <span className="sr-only">Search notes</span>
        <input
          id="notes-search"
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Search notes"
          className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none"
        />
      </label>
      <div role="group" aria-label="Filter notes" className="flex flex-wrap gap-2">
        {FILTERS.map((option) => (
          <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => onFilter(option.value)} className={chipClass(filter === option.value)}>
            {option.value === 'pinned' && <PinIcon />}
            {option.label}
          </button>
        ))}
      </div>

      {/* Result count for screen readers when searching or filtering (silent on the unfiltered list). */}
      <p role="status" className="sr-only">
        {query.trim() || filter !== 'all'
          ? notes.length === 0
            ? (query.trim() ? `No notes match “${query.trim()}”` : 'No notes in this view')
            : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`
          : ''}
      </p>

      {notes.length === 0 ? (
        <EmptyList totalCount={totalCount} query={query} filter={filter} onQuery={onQuery} onFilter={onFilter} onNew={onNew} />
      ) : (
        <ul aria-label="Notes" className="grid">
          {notes.map((note) => {
            const selected = note.id === selectedId;
            const text = excerpt(note.body ?? '');
            return (
              <li key={note.id} className="border-b border-[var(--border)] last:border-b-0">
                <button
                  id={`note-row-${note.id}`}
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onOpen(note.id)}
                  className={`my-1 grid w-full min-h-14 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-xl px-3 py-2.5 text-left transition-colors ${selected ? 'bg-[var(--primary-soft)]' : 'hover:bg-[var(--secondary)]'} ${focusRing}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-[0.95rem] font-semibold text-[var(--foreground)]">
                    {note.is_pinned && <PinIcon className="h-3.5 w-3.5 text-[var(--primary-text)]" />}
                    <span className="truncate">{note.title}</span>
                    {note.is_pinned && <span className="sr-only">Pinned</span>}
                  </span>
                  <span className="text-xs tabular-nums text-[var(--secondary-foreground)]">{editedLabel(note.updated_at, timeZone, todayKey)}</span>
                  {text && <span className="col-span-2 truncate text-[0.8125rem] text-[var(--secondary-foreground)]">{text}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function EmptyList({
  totalCount,
  query,
  filter,
  onQuery,
  onFilter,
  onNew,
}: {
  totalCount: number;
  query: string;
  filter: NotesFilter;
  onQuery: (query: string) => void;
  onFilter: (filter: NotesFilter) => void;
  onNew: () => void;
}) {
  const action = `mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] ${focusRing}`;
  if (totalCount === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-6">
        <p className="font-semibold">No notes yet</p>
        <p className="mt-1 max-w-prose text-sm leading-6 text-[var(--secondary-foreground)]">Keep an idea, a list, or something worth remembering. A few words is enough.</p>
        <button type="button" onClick={onNew} className={`${action} -ml-3`}><PlusIcon />Write a note</button>
      </div>
    );
  }
  if (query.trim()) {
    return (
      <div className="px-3 py-4">
        <p className="text-sm text-[var(--secondary-foreground)]">No notes match “{query.trim()}”.</p>
        <button type="button" onClick={() => onQuery('')} className={`${action} -ml-3`}>Clear search</button>
      </div>
    );
  }
  return (
    <div className="px-3 py-4">
      <p className="text-sm text-[var(--secondary-foreground)]">
        {filter === 'pinned' ? 'Nothing pinned yet. Open a note and tap Pin to keep it at the top.' : 'No notes edited this week.'}
      </p>
      <button type="button" onClick={() => onFilter('all')} className={`${action} -ml-3`}>Show all notes</button>
    </div>
  );
}
