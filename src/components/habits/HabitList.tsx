'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteHabits } from '@/actions/habits';
import { Button, Modal, ModalFooter } from '@/components/ui';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { Category, Habit, HabitCompletion } from '@/types/database';

export interface HabitWithCategory extends Habit { categories: Category | null }
type DisplayFilter = 'all' | 'incomplete' | 'completed';
type SortMode = 'name' | 'status';
type ViewMode = 'grid' | 'list';

export function HabitList({ habits, completions, page = 1, hasNextPage = false, categoryKey = 'all' }: { habits: HabitWithCategory[]; completions: HabitCompletion[]; page?: number; hasNextPage?: boolean; categoryKey?: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<DisplayFilter>('all');
  const [sort, setSort] = useState<SortMode>('name');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const completionMap = useMemo(() => new Map(completions.map((item) => [item.habit_id, item])), [completions]);
  const isComplete = useCallback((habit: Habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id)), [completionMap]);
  const visible = useMemo(() => habits.filter((habit) => filter === 'all' || (filter === 'completed' ? isComplete(habit) : !isComplete(habit))).sort((a, b) => sort === 'status' ? Number(isComplete(a)) - Number(isComplete(b)) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)), [habits, filter, sort, isComplete]);
  const toggle = (id: string) => setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
  const cancel = () => { setSelecting(false); setSelected([]); setError(null); };
  const remove = () => startTransition(async () => { const result = await deleteHabits(selected); if (result.error || result.deletedCount !== selected.length) { setError(result.error?.message ?? 'Some selected habits could not be deleted.'); return; } setConfirming(false); cancel(); router.refresh(); });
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

  return <>
    <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-[0_8px_24px_rgb(48_61_52_/_0.04)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-3 rounded-xl bg-[var(--secondary)] p-1" aria-label="Habit completion view">
          {(['all', 'incomplete', 'completed'] as DisplayFilter[]).map((value) => <button key={value} onClick={() => setFilter(value)} aria-pressed={filter === value} className={`min-h-11 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${filter === value ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>{value === 'incomplete' ? 'Not complete' : value[0].toUpperCase() + value.slice(1)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2"><div className="inline-flex rounded-xl bg-[var(--secondary)] p-1" aria-label="Habit layout">{(['grid', 'list'] as ViewMode[]).map((mode) => <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => changeView(mode)} className={`interaction-target min-h-11 rounded-lg px-3 text-sm font-medium capitalize ${viewMode === mode ? 'bg-[var(--card)] shadow-sm' : ''}`}>{mode}</button>)}</div><label className="text-sm text-[var(--muted-foreground)]" htmlFor="habit-sort">Sort</label><select id="habit-sort" value={sort} onChange={(event) => setSort(event.target.value as SortMode)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value="name">Name</option><option value="status">Completion</option></select>{!selecting && <Button variant="secondary" onClick={() => setSelecting(true)}>Select</Button>}</div>
      </div>
      {selecting && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3"><span className="text-sm font-medium">{selected.length} selected</span><div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => setSelected(selected.length === visible.length ? [] : visible.map((habit) => habit.id))}>{selected.length === visible.length ? 'Clear visible' : 'Select visible'}</Button><Button size="sm" variant="danger" onClick={() => setConfirming(true)} disabled={selected.length === 0}>Delete selected</Button><Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button></div></div>}
    </div>

    {visible.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/40 p-8 text-center text-sm text-[var(--muted-foreground)]">No {filter === 'all' ? '' : filter === 'incomplete' ? 'not-complete ' : 'completed '}habits to show.</div> : <div data-view={viewMode} className={viewMode === 'grid' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-2'}>{visible.map((habit) => {
      const complete = isComplete(habit);
      const content = <HabitSummary habit={habit} complete={complete} />;
      return selecting ? <button key={habit.id} onClick={() => toggle(habit.id)} aria-pressed={selected.includes(habit.id)} className={`interaction-target flex ${viewMode === 'grid' ? 'min-h-28' : 'min-h-16'} w-full items-center gap-3 rounded-2xl border p-4 text-left ${selected.includes(habit.id) ? 'border-[#356859] bg-[#e5f0e8] dark:bg-[#2e4738]' : 'border-[var(--border)] bg-[var(--card)]'}`}><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${selected.includes(habit.id) ? 'border-[#356859] bg-[#356859] text-white' : 'border-[var(--border)]'}`}>{selected.includes(habit.id) && '✓'}</span>{content}</button> : <Link key={habit.id} prefetch={false} href={`/habits/${habit.id}`} className={`interaction-target block ${viewMode === 'grid' ? 'min-h-28' : 'min-h-16'} rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]`}>{content}</Link>;
    })}</div>}

    {(page > 1 || hasNextPage) && <nav aria-label="Habit list pages" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 text-sm"><span className="text-[var(--muted-foreground)]">Page {page}</span><div className="flex gap-2">{page > 1 && <Link prefetch={false} href={habitPageHref(categoryKey, page - 1)} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--secondary)] px-4 font-medium text-[var(--foreground)] transition-colors hover:bg-[#e1dacd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Previous</Link>}{hasNextPage && <Link prefetch={false} href={habitPageHref(categoryKey, page + 1)} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--secondary)] px-4 font-medium text-[var(--foreground)] transition-colors hover:bg-[#e1dacd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Next</Link>}</div></nav>}

    <Modal isOpen={confirming} onClose={() => !pending && setConfirming(false)} title="Delete selected habits?" size="sm"><p className="text-sm text-[var(--muted-foreground)]">Delete exactly <strong>{selected.length}</strong> {selected.length === 1 ? 'habit' : 'habits'} and their completion history? This cannot be undone.</p>{error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}<ModalFooter><Button variant="secondary" onClick={() => setConfirming(false)} disabled={pending}>Cancel</Button><Button variant="danger" onClick={remove} isLoading={pending}>Delete {selected.length}</Button></ModalFooter></Modal>
  </>;
}

function habitPageHref(categoryKey: string, page: number): string {
  const category = encodeURIComponent(categoryKey);
  return page === 1 ? `/habits?category=${category}` : `/habits?category=${category}&page=${page}`;
}

function HabitSummary({ habit, complete }: { habit: HabitWithCategory; complete: boolean }) {
  return <div className="flex min-w-0 flex-1 items-center justify-between gap-4"><div className="flex min-w-0 items-center gap-3">{habit.categories && <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}<div className="min-w-0"><div className="truncate font-semibold text-[var(--card-foreground)]">{habit.name}</div><div className="mt-1 text-sm capitalize text-[var(--muted-foreground)]">{habit.schedule_type === 'daily' ? 'Daily' : habit.schedule_type.replaceAll('_', ' ')}</div></div></div><span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${complete ? 'bg-[#e5f0e8] text-[#477760] dark:bg-[#335544] dark:text-[#c7e4d1]' : 'bg-[var(--secondary)] text-[var(--muted-foreground)]'}`}>{complete ? 'Completed' : 'Not complete'}</span></div>;
}
