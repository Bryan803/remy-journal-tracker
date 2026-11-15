'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { LateBadge } from '@/components/ui';
import { dateKeyFromTimestamp } from '@/lib/calendar-date';
import { reminderDayLabel, reminderLateDays, reminderWhenLabel } from '@/lib/notes/display';
import type { Note } from '@/types/database';
import { BellIcon, CheckIcon, PlusIcon } from './icons';

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

/** From this many reminders the band offers "Show all" (a wrapped grid instead of a scrolling row). */
export const SHOW_ALL_FROM = 4;
/** Fixed id: focus lands here after the last reminder is marked done. One band per page. */
const HEADING_ID = 'notes-coming-up-heading';

/** Reminder tiles: overdue first (with LateBadge), then today, then later. Completed ones fold under "Done · N". */
export function ComingUpBand({
  reminders,
  completed,
  timeZone,
  todayKey,
  breakDays,
  busyId,
  onToggleDone,
  onEdit,
  onAddReminder,
}: {
  reminders: Note[];
  completed: Note[];
  timeZone: string;
  todayKey: string;
  /** Break day keys: they never count toward Late badges. */
  breakDays?: readonly string[];
  busyId: string | null;
  onToggleDone: (note: Note, done: boolean) => void;
  onEdit: (note: Note) => void;
  onAddReminder: () => void;
}) {
  const [doneOpen, setDoneOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const doneId = useId();
  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const canShowAll = reminders.length >= SHOW_ALL_FROM;
  const grid = canShowAll && showAll;

  // Right-edge fade while the band can still scroll further right.
  useEffect(() => {
    const list = listRef.current;
    if (!list || grid) return;
    const update = () => setFadeRight(list.scrollWidth - list.clientWidth - list.scrollLeft > 4);
    update();
    list.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(list);
    return () => {
      list.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [grid, reminders.length]);

  return (
    <section aria-labelledby={HEADING_ID} className="min-w-0">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id={HEADING_ID} tabIndex={-1} className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.06em] text-[var(--secondary-foreground)] focus:outline-none">
          <BellIcon className="h-4 w-4" /><span>Coming up <span className="tabular-nums" aria-hidden="true">· {reminders.length}</span></span>
          <span className="sr-only">, {reminders.length} {reminders.length === 1 ? 'reminder' : 'reminders'}</span>
        </h2>
        <div className="-mr-2 flex items-center">
          {canShowAll && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
              className={`min-h-11 rounded-xl px-2 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] ${focusRing}`}
            >
              {showAll ? 'Show less' : 'Show all'}
            </button>
          )}
          {completed.length > 0 && (
            <button
              type="button"
              aria-expanded={doneOpen}
              aria-controls={doneOpen ? doneId : undefined}
              onClick={() => setDoneOpen((value) => !value)}
              className={`min-h-11 rounded-xl px-2 text-sm font-semibold tabular-nums text-[var(--primary-text)] hover:bg-[var(--primary-soft)] ${focusRing}`}
            >
              Done · {completed.length}
            </button>
          )}
        </div>
      </div>

      {reminders.length === 0 ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-[var(--border)] bg-[var(--card)] py-2 pl-4 pr-2">
          <p className="text-sm text-[var(--secondary-foreground)]">Nothing coming up. A reminder can nudge you at the right moment.</p>
          <button type="button" onClick={onAddReminder} className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] ${focusRing}`}>
            <PlusIcon />Add a reminder
          </button>
        </div>
      ) : (
        <div className="relative">
          <ul
            ref={listRef}
            aria-label="Reminders"
            data-layout={grid ? 'grid' : 'row'}
            className={grid
              ? 'mt-1 grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3 pb-2'
              : '-mx-4 mt-1 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:thin] lg:mx-0 lg:scroll-px-0 lg:px-0'}
          >
            {reminders.map((note) => {
              const late = reminderLateDays(note, timeZone, todayKey, breakSet);
              const when = note.reminder_at ? reminderWhenLabel(note.reminder_at, timeZone, todayKey) : 'No time set';
              const isToday = note.reminder_at ? dateKeyFromTimestamp(note.reminder_at, timeZone) === todayKey : false;
              return (
                <li key={note.id} className={`relative ${grid ? '' : 'w-[12.5rem] shrink-0 snap-start lg:min-w-[11rem] lg:max-w-[16rem] lg:flex-1'} ${busyId === note.id ? 'opacity-60' : ''}`}>
                  {/* First in DOM order (and visually top-left); a sibling of the tile button, never nested in it. */}
                  <button
                    id={`reminder-done-${note.id}`}
                    type="button"
                    onClick={() => onToggleDone(note, true)}
                    disabled={busyId === note.id}
                    aria-label={`Mark ${note.title} done`}
                    className={`group absolute left-1 top-1 z-10 grid h-11 w-11 place-items-center rounded-full ${focusRing}`}
                  >
                    <span className="grid h-[1.375rem] w-[1.375rem] place-items-center rounded-full border-[1.75px] border-[var(--secondary-foreground)] text-transparent transition-colors group-hover:border-[var(--done)] group-hover:text-[var(--done)]">
                      <CheckIcon className="h-3 w-3" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(note)}
                    aria-label={`Edit reminder: ${note.title}, ${when}${late > 0 ? `, late ${late} ${late === 1 ? 'day' : 'days'}` : ''}`}
                    className={`grid h-full w-full content-start gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 text-left shadow-[0_6px_18px_rgb(48_61_52_/_0.05)] transition-[border-color,transform] hover:border-[color-mix(in_srgb,var(--primary)_35%,var(--border))] active:scale-[0.99] ${focusRing}`}
                  >
                    <span className="flex min-h-6 items-center justify-end">
                      {late > 0 ? (
                        <LateBadge days={late} />
                      ) : note.reminder_at ? (
                        <span className={`text-xs tabular-nums ${isToday ? 'font-semibold text-[var(--primary-text)]' : 'text-[var(--secondary-foreground)]'}`}>
                          {reminderDayLabel(note.reminder_at, timeZone, todayKey)}
                        </span>
                      ) : null}
                    </span>
                    <span className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--foreground)]">{note.title}</span>
                    <span className="text-xs tabular-nums text-[var(--secondary-foreground)]">{when}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!grid && fadeRight && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 -right-4 w-12 bg-gradient-to-l from-[var(--background)] to-transparent lg:right-0" />
          )}
        </div>
      )}

      {completed.length > 0 && doneOpen && (
        <ul id={doneId} aria-label="Done reminders" className="mt-2 grid gap-1 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 sm:grid-cols-2 lg:grid-cols-3">
          {completed.map((note) => (
            <li key={note.id} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleDone(note, false)}
                disabled={busyId === note.id}
                aria-label={`Mark ${note.title} not done`}
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${focusRing}`}
              >
                <span className="grid h-[1.375rem] w-[1.375rem] place-items-center rounded-full bg-[var(--done)] text-[var(--card)]">
                  <CheckIcon className="h-3 w-3" />
                </span>
              </button>
              <button type="button" onClick={() => onEdit(note)} className={`min-h-11 min-w-0 flex-1 truncate rounded-xl px-2 text-left text-sm text-[var(--secondary-foreground)] hover:bg-[var(--secondary)] ${focusRing}`}>
                {note.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
