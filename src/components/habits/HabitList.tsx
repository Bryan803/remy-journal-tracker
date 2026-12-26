'use client';

import { Select } from '@/components/ui/Select';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setHabitsArchived } from '@/actions/habits';
import { Button, ConfirmModal, StreakChip } from '@/components/ui';
import type { OnTimeStreak } from '@/lib/stats/calculations';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { Category, Habit, HabitCompletion } from '@/types/database';

export interface HabitWithCategory extends Habit { categories: Category | null }
export interface CategoryChip { id: string; name: string; color: string; count: number }
type DisplayFilter = 'all' | 'incomplete' | 'completed';
type SortMode = 'name' | 'status';
type ViewMode = 'grid' | 'list';

const UNCATEGORIZED_KEY = 'uncategorized';
const ARCHIVED_KEY = 'archived';

function scheduleLabel(habit: Habit): string {
  switch (habit.schedule_type) {
    case 'daily':
      return 'Daily';
    case 'specific_days': {
      const days = (habit.schedule_config as { days?: number[] })?.days ?? [];
      const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days.length ? days.map((day) => names[day]).join(', ') : 'Specific days';
    }
    case 'times_per_week': {
      const times = (habit.schedule_config as { times?: number })?.times ?? 1;
      return `${times}× a week`;
    }
    case 'every_x_days': {
      const interval = (habit.schedule_config as { interval?: number })?.interval ?? 1;
      return interval === 1 ? 'Daily' : `Every ${interval} days`;
    }
    default:
      return String(habit.schedule_type).replace(/_/g, ' ');
  }
}

export function HabitList({ habits, completions, page = 1, hasNextPage = false, categoryKey = 'all', categoryChips = [], uncategorizedCount = 0, archivedCount = 0, streaks = {} }: { habits: HabitWithCategory[]; completions: HabitCompletion[]; page?: number; hasNextPage?: boolean; categoryKey?: string; categoryChips?: CategoryChip[]; uncategorizedCount?: number; archivedCount?: number; /** Current on-time streaks (2 or more) by habit id, as of today. */ streaks?: Record<string, OnTimeStreak> }) {
  const router = useRouter();
  const [filter, setFilter] = useState<DisplayFilter>('all');
  const [sort, setSort] = useState<SortMode>('name');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const completionMap = useMemo(() => new Map(completions.map((item) => [item.habit_id, item])), [completions]);
  const isComplete = useCallback((habit: Habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id)), [completionMap]);
  const visible = useMemo(() => habits.filter((habit) => filter === 'all' || (filter === 'completed' ? isComplete(habit) : !isComplete(habit))).sort((a, b) => sort === 'status' ? Number(isComplete(a)) - Number(isComplete(b)) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)), [habits, filter, sort, isComplete]);
  // The selection outlives a filter or page change, so only the habits on screen count.
  const selected = visible.filter((habit) => selection.includes(habit.id)).map((habit) => habit.id);
  const showingAll = categoryKey === 'all';
  const showingArchived = categoryKey === ARCHIVED_KEY;
  const groups = useMemo(() => {
    if (!showingAll) return null;
    const order = [...categoryChips.map((chip) => chip.id), UNCATEGORIZED_KEY];
    const byKey = new Map<string, { chip: CategoryChip | null; habits: HabitWithCategory[] }>();
    for (const habit of visible) {
      const key = habit.category_id ?? UNCATEGORIZED_KEY;
      if (!byKey.has(key)) byKey.set(key, { chip: categoryChips.find((chip) => chip.id === key) ?? null, habits: [] });
      byKey.get(key)!.habits.push(habit);
    }
    return order
      .filter((key) => byKey.has(key))
      .map((key) => {
        const bucket = byKey.get(key)!;
        const done = bucket.habits.filter((habit) => isComplete(habit)).length;
        return {
          key,
          name: bucket.chip?.name ?? 'Uncategorized',
          color: bucket.chip?.color ?? null,
          habits: bucket.habits,
          done,
          total: bucket.habits.length,
        };
      });
  }, [showingAll, visible, categoryChips, isComplete]);
  const toggle = (id: string) => setSelection((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
  const cancel = () => { setSelecting(false); setSelection([]); setError(null); };
  const archiveOrRestore = () => startTransition(async () => {
    const result = await setHabitsArchived(selected, !showingArchived);
    setConfirming(false);
    if (result.error || result.count !== selected.length) { setError(result.error?.message ?? `Some selected habits could not be ${showingArchived ? 'restored' : 'archived'}.`); return; }
    cancel();
    router.refresh();
  });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = window.localStorage.getItem('remy-habit-view');
      if (saved === 'grid' || saved === 'list') setViewMode(saved);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const changeView = (next: ViewMode) => {
    setViewMode(next);
    window.localStorage.setItem('remy-habit-view', next);
  };

  const chips: Array<{ key: string; label: string; ariaLabel?: string; color: string | null; count: number | null; href: string }> = [
    { key: 'all', label: 'All', ariaLabel: 'All habits', color: null, count: null, href: '/habits' },
    ...categoryChips.map((chip) => ({ key: chip.id, label: chip.name, color: chip.color, count: chip.count, href: `/habits?category=${encodeURIComponent(chip.id)}` })),
  ];
  if (uncategorizedCount > 0 || categoryKey === UNCATEGORIZED_KEY) {
    chips.push({ key: UNCATEGORIZED_KEY, label: 'Uncategorized', color: null, count: uncategorizedCount, href: `/habits?category=${UNCATEGORIZED_KEY}` });
  }
  if (archivedCount > 0 || showingArchived) {
    chips.push({ key: ARCHIVED_KEY, label: 'Archived', color: null, count: archivedCount, href: `/habits?category=${ARCHIVED_KEY}` });
  }

  return <>
    <nav aria-label="Filter by category" className="mt-4 flex flex-wrap gap-2">
      {chips.map((chip) => {
        const active = chip.key === categoryKey;
        return <Link
          key={chip.key}
          href={chip.href}
          aria-label={chip.ariaLabel}
          aria-current={active ? 'page' : undefined}
          className={`interaction-target inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${active ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}
        >
          {chip.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: chip.color }} aria-hidden="true" />}
          <span>{chip.label}</span>
          {chip.count !== null && <span className="tabular-nums text-xs text-[var(--muted-foreground)]">{chip.count}</span>}
        </Link>;
      })}
    </nav>

    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2">
      <div className="grid grid-cols-3 rounded-xl bg-[var(--secondary)] p-1" aria-label="Habit completion view">
        {(['all', 'incomplete', 'completed'] as DisplayFilter[]).map((value) => <button key={value} onClick={() => setFilter(value)} aria-pressed={filter === value} className={`min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${filter === value ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>{value === 'incomplete' ? 'Not complete' : value[0].toUpperCase() + value.slice(1)}</button>)}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-[var(--secondary)] p-1" aria-label="Habit layout">{(['grid', 'list'] as ViewMode[]).map((mode) => <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => changeView(mode)} className={`interaction-target min-h-11 rounded-lg px-3 text-sm font-medium capitalize ${viewMode === mode ? 'bg-[var(--card)] shadow-sm' : ''}`}>{mode}</button>)}</div>
        <label className="sr-only" htmlFor="habit-sort">Sort</label>
        <Select id="habit-sort" aria-label="Sort habits" value={sort} onChange={(event) => setSort(event.target.value as SortMode)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value="name">Sort: Name</option><option value="status">Sort: Completion</option></Select>
        {!selecting && <Button variant="secondary" onClick={() => setSelecting(true)}>Select</Button>}
      </div>
      {selecting && <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-2"><span className="text-sm font-medium">{selected.length} selected</span><div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => setSelection(selected.length === visible.length ? [] : visible.map((habit) => habit.id))}>{selected.length === visible.length ? 'Clear visible' : 'Select visible'}</Button><Button size="sm" onClick={showingArchived ? archiveOrRestore : () => setConfirming(true)} isLoading={pending} disabled={selected.length === 0}>{showingArchived ? 'Restore' : 'Archive'}</Button><Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button></div>{error && <p role="alert" className="w-full text-sm text-[var(--danger)]">{error}</p>}</div>}
    </div>

    {visible.length === 0 ? (
      <div className="mt-4 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/40 p-8 text-center text-sm text-[var(--muted-foreground)]">No {filter === 'all' ? '' : filter === 'incomplete' ? 'not-complete ' : 'completed '}habits to show.</div>
    ) : groups ? (
      <div className="mt-4 space-y-5">
        {groups.map((group) => (
          <section key={group.key} className="rounded-2xl border border-[var(--border)] bg-[var(--card)]" aria-label={group.name}>
            <div className="flex items-center gap-2.5 px-4 pt-4 pb-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: group.color ?? 'var(--border)' }} aria-hidden="true" />
              <h2 className="text-base font-semibold">{group.name}</h2>
              <span className="ml-auto text-xs text-[var(--muted-foreground)] tabular-nums">{group.done} of {group.total} done today</span>
            </div>
            {viewMode === 'grid'
              ? <div className="grid grid-cols-1 gap-2 p-3 pt-1 sm:grid-cols-2 xl:grid-cols-3">{group.habits.map((habit) => renderHabit(habit))}</div>
              : <div>{group.habits.map((habit) => renderHabit(habit))}</div>}
          </section>
        ))}
      </div>
    ) : (
      <div data-view={viewMode} className={`mt-4 ${viewMode === 'grid' ? 'grid gap-2 sm:grid-cols-2 xl:grid-cols-3' : 'overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]'}`}>{visible.map((habit) => renderHabit(habit))}</div>
    )}

    {(page > 1 || hasNextPage) && <nav aria-label="Habit list pages" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 text-sm"><span className="text-[var(--muted-foreground)]">Page {page}</span><div className="flex gap-2">{page > 1 && <Link href={habitPageHref(categoryKey, page - 1)} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--secondary)] px-4 font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Previous</Link>}{hasNextPage && <Link href={habitPageHref(categoryKey, page + 1)} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--secondary)] px-4 font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Next</Link>}</div></nav>}

    <ConfirmModal open={confirming} title="Archive selected habits?" confirmLabel={`Archive ${selected.length}`} pending={pending} onConfirm={archiveOrRestore} onClose={() => setConfirming(false)}>They leave Home, the planner, reminders, and statistics. Their history is kept, and you can restore them under Archived.</ConfirmModal>
  </>;

  function renderHabit(habit: HabitWithCategory) {
    const complete = isComplete(habit);
    if (selecting) {
      const picked = selected.includes(habit.id);
      return <button key={habit.id} onClick={() => toggle(habit.id)} aria-pressed={picked} className={`interaction-target flex ${viewMode === 'grid' ? 'min-h-24 rounded-2xl border p-4' : 'min-h-16 w-full border-b border-[var(--border)] px-4 py-3 last:border-b-0'} w-full items-center gap-3 text-left ${picked ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : viewMode === 'grid' ? 'border-[var(--border)] bg-[var(--card)]' : ''}`}><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${picked ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]' : 'border-[var(--border)]'}`}>{picked && '✓'}</span><HabitSummary habit={habit} complete={complete} streak={streaks[habit.id]} /></button>;
    }
    return <Link key={habit.id} href={`/habits/${habit.id}`} className={`interaction-target ${viewMode === 'grid' ? 'block min-h-24 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4' : 'flex min-h-16 items-center border-b border-[var(--border)] px-4 py-3 last:border-b-0 hover:bg-[var(--secondary)]/40'}`}><HabitSummary habit={habit} complete={complete} streak={streaks[habit.id]} withChevron={viewMode === 'list'} /></Link>;
  }
}

function habitPageHref(categoryKey: string, page: number): string {
  const category = encodeURIComponent(categoryKey);
  return page === 1 ? `/habits?category=${category}` : `/habits?category=${category}&page=${page}`;
}

function HabitSummary({ habit, complete, streak, withChevron = false }: { habit: HabitWithCategory; complete: boolean; streak?: OnTimeStreak; withChevron?: boolean }) {
  return <div className="flex min-w-0 flex-1 items-center gap-3">
    {habit.categories && <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} aria-hidden="true" />}
    <div className="min-w-0 flex-1">
      <div className="truncate font-semibold text-[var(--card-foreground)]">{habit.name}</div>
      <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="truncate text-sm text-[var(--muted-foreground)]">{scheduleLabel(habit)}</span>
        {streak && <StreakChip count={streak.count} unit={streak.unit} capped={streak.capped} className="shrink-0" />}
      </div>
    </div>
    {habit.is_active && <span className={`shrink-0 whitespace-nowrap text-sm font-semibold ${complete ? 'inline-flex items-center gap-1.5 text-[var(--done)]' : 'text-[var(--muted-foreground)]'}`}>
      {complete && <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>}
      {complete ? 'Done' : 'Not logged'}
    </span>}
    {withChevron && <svg className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>}
  </div>;
}
