'use client';

import { useState, useTransition } from 'react';
import { createCategory, deleteCategory, updateCategory } from '@/actions/categories';
import { DEFAULT_CATEGORY_COLORS } from '@/lib/categories';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { Category } from '@/types/database';

export function CategoryManager({ initialCategories }: { initialCategories: Category[] }) {
  const [categories, setCategories] = useState(initialCategories);
  const [editing, setEditing] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');

  return <>
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_10px_30px_rgb(48_61_52_/_0.06)] sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-4"><div><h2 className="font-semibold text-[var(--card-foreground)]">Habit categories</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">{categories.length} {categories.length === 1 ? 'category' : 'categories'}</p></div><Button onClick={() => { setError(''); setCreating(true); }}>Add category</Button></div>
      {categories.length === 0 ? <button onClick={() => setCreating(true)} className="min-h-28 w-full rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/45 px-5 text-sm text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">No categories yet. Create your first group.</button> : <div className="divide-y divide-[var(--border)]">{categories.map((category) => <div key={category.id} className="flex min-h-16 items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><span className="h-5 w-5 shrink-0 rounded-full ring-4 ring-[var(--secondary)]" style={{ backgroundColor: category.color }} /><span className="truncate font-medium text-[var(--card-foreground)]">{category.name}</span></div><div className="flex gap-1"><button onClick={() => { setError(''); setEditing(category); }} className="min-h-11 rounded-xl px-3 text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Edit</button><button onClick={() => { setError(''); setDeleting(category); }} className="min-h-11 rounded-xl px-3 text-sm font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)]">Delete</button></div></div>)}</div>}
    </section>

    <CategoryForm open={creating} title="New category" pending={pending} error={error} onClose={() => setCreating(false)} onSubmit={(name, color) => startTransition(async () => { const result = await createCategory({ name, color }); if (result.error || !result.data) return setError(result.error?.message ?? 'Could not create the category.'); setCategories((items) => [...items, result.data as Category].sort((a, b) => a.name.localeCompare(b.name))); setCreating(false); })} />
    <CategoryForm open={Boolean(editing)} title="Edit category" category={editing ?? undefined} pending={pending} error={error} onClose={() => setEditing(null)} onSubmit={(name, color) => editing && startTransition(async () => { const result = await updateCategory(editing.id, { name, color }); if (result.error || !result.data) return setError(result.error?.message ?? 'Could not update the category.'); setCategories((items) => items.map((item) => item.id === editing.id ? result.data as Category : item).sort((a, b) => a.name.localeCompare(b.name))); setEditing(null); })} />
    <Modal isOpen={Boolean(deleting)} onClose={() => !pending && setDeleting(null)} title="Delete category?" size="sm"><p className="text-sm leading-6 text-[var(--muted-foreground)]">Habits in <strong>{deleting?.name}</strong> will become uncategorized. The habits themselves will not be deleted.</p>{error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}<ModalFooter><Button variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>Cancel</Button><Button variant="danger" isLoading={pending} onClick={() => deleting && startTransition(async () => { const result = await deleteCategory(deleting.id); if (result.error) return setError(result.error.message); setCategories((items) => items.filter((item) => item.id !== deleting.id)); setDeleting(null); })}>Delete</Button></ModalFooter></Modal>
  </>;
}

function CategoryForm({ open, title, category, pending, error, onClose, onSubmit }: { open: boolean; title: string; category?: Category; pending: boolean; error: string; onClose: () => void; onSubmit: (name: string, color: string) => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState(category?.color ?? DEFAULT_CATEGORY_COLORS[0]);
  const formKey = `${category?.id ?? 'new'}-${open}`;
  return <Modal key={formKey} isOpen={open} onClose={onClose} title={title}><label className="block text-sm font-medium">Name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><fieldset className="mt-5"><legend className="mb-3 text-sm font-medium">Color</legend><div className="flex flex-wrap gap-3">{DEFAULT_CATEGORY_COLORS.map((value) => <button key={value} onClick={() => setColor(value)} aria-label={`Choose color ${value}`} aria-pressed={color === value} className={`h-11 w-11 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 ${color === value ? 'scale-110 ring-2 ring-[var(--ring)] ring-offset-2 ring-offset-[var(--card)]' : 'hover:scale-105'}`} style={{ backgroundColor: value }} />)}</div></fieldset>{error && <p role="alert" className="mt-4 text-sm text-[var(--danger)]">{error}</p>}<ModalFooter><Button variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button><Button isLoading={pending} disabled={!name.trim()} onClick={() => onSubmit(name.trim(), color)}>Save category</Button></ModalFooter></Modal>;
}
