'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importTaskHistory, restoreTaskHistory, type HistoryFilter, type HistoryItem } from '@/actions/task-history';
import { Button } from '@/components/ui';
import { parseTaskHistory } from '@/lib/tasks/history';

export function TaskHistoryView({ initialItems, timeZone }: { initialItems: HistoryItem[]; timeZone: string }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [previousItems, setPreviousItems] = useState(initialItems);
  if (previousItems !== initialItems) { setPreviousItems(initialItems); setItems(initialItems); }
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [message, setMessage] = useState('');
  const [pending, startTransition] = useTransition();
  const groups = new Map<string, HistoryItem[]>();
  const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'medium' });
  for (const item of items) {
    if (filter !== 'all' && item.action !== filter) continue;
    const date = dateFormat.format(new Date(item.created_at));
    groups.set(date, [...(groups.get(date) ?? []), item]);
  }
  const exportHistory = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(items.filter((item) => item.action !== 'completed'), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'remy-task-history.json'; link.click(); URL.revokeObjectURL(url);
  };
  return <section className="rounded-3xl bg-[var(--card)] p-4 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-semibold tracking-tight">Task history</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Kept for 30 days. Restore deleted tasks or revisit completed days.</p></div><div className="flex gap-2"><Button variant="secondary" onClick={exportHistory}>Export</Button><label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-[var(--border)] px-4 text-sm focus-within:ring-2 focus-within:ring-[var(--ring)]">Import<input aria-label="Import history" type="file" accept=".json,application/json" disabled={pending} className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; startTransition(async () => { try { const text = await file.text(); parseTaskHistory(text); const result = await importTaskHistory(text); if (result.error) throw result.error; setMessage(`Imported ${result.data} entries.`); router.refresh(); } catch (error) { setMessage((error as Error).message); } }); event.target.value = ''; }} /></label></div></header>
    <div className="my-5 flex flex-wrap gap-2" aria-label="History filters">{(['all', 'deleted', 'completed', 'moved'] as const).map((value) => <Button key={value} variant={filter === value ? 'primary' : 'secondary'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value[0].toUpperCase() + value.slice(1)}</Button>)}</div>
    {message && <p role="status" className="mb-4 text-sm">{message}</p>}
    {groups.size === 0 && <p className="rounded-2xl bg-[var(--secondary)] p-6 text-sm text-[var(--muted-foreground)]">No {filter === 'all' ? '' : `${filter} `}tasks in the last 30 days.</p>}
    {[...groups].map(([date, rows]) => <section key={date} className="mt-6"><h2 className="mb-3 text-sm font-semibold text-[var(--muted-foreground)]">{date}</h2><ul className="space-y-2">{rows.map((item) => <li key={`${item.action}-${item.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--secondary)] p-4"><div className="min-w-0"><h3 className="break-words font-medium">{item.name}</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">{item.action} · {item.source === 'backlog' ? 'Backlog' : String((item.snapshot.task as { type?: string })?.type ?? 'Day task')}{item.original_date && ` · Assigned ${item.original_date}`}{item.moved_to_date && ` · Moved to ${item.moved_to_date}`} · {new Intl.DateTimeFormat('en-GB', { timeZone, timeStyle: 'short' }).format(new Date(item.created_at))}</p></div>{item.action === 'deleted' && <Button variant="secondary" disabled={pending} aria-label={`Restore ${item.name}`} onClick={() => startTransition(async () => { const result = await restoreTaskHistory(item.id); if (result.error) setMessage(result.error.message); else { setItems((current) => current.filter((row) => row.id !== item.id)); setMessage('Task restored.'); router.refresh(); } })}>Restore</Button>}{item.action === 'completed' && <Link href={`/?date=${item.original_date}`} className="inline-flex min-h-11 items-center text-sm font-semibold">View day →</Link>}</li>)}</ul></section>)}
  </section>;
}
