'use client';

import { FormEvent, useState } from 'react';
import { createJournalTemplate, deleteJournalTemplate, updateJournalTemplate, type JournalTemplateInput } from '@/actions/journal-templates';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { JournalTemplate } from '@/types/database';

const emptyDraft: JournalTemplateInput = { name: '', description: '', content: '', isFavorite: false, isDefault: false };

export function JournalTemplateManager({ initialTemplates }: { initialTemplates: JournalTemplate[] }) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [draft, setDraft] = useState<JournalTemplateInput>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const openCreate = (seed?: Partial<JournalTemplateInput>) => {
    setEditingId(null); setDraft({ ...emptyDraft, ...seed }); setError(null); setIsOpen(true);
  };
  const openEdit = (template: JournalTemplate) => {
    setEditingId(template.id);
    setDraft({ name: template.name, description: template.description ?? '', content: template.content, isFavorite: template.is_favorite, isDefault: template.is_default });
    setError(null); setIsOpen(true);
  };
  const close = () => { if (!isSaving) setIsOpen(false); };
  const save = async (event: FormEvent) => {
    event.preventDefault(); setIsSaving(true); setError(null);
    const result = editingId ? await updateJournalTemplate(editingId, draft) : await createJournalTemplate(draft);
    setIsSaving(false);
    if (result.error || !result.data) { setError(result.error?.message ?? 'Could not save the template.'); return; }
    setTemplates((items) => {
      const next = editingId ? items.map((item) => item.id === result.data!.id ? result.data! : { ...item, is_default: result.data!.is_default ? false : item.is_default }) : [result.data!, ...items.map((item) => result.data!.is_default ? { ...item, is_default: false } : item)];
      return next.sort((a, b) => Number(b.is_default) - Number(a.is_default) || Number(b.is_favorite) - Number(a.is_favorite) || b.updated_at.localeCompare(a.updated_at));
    });
    setIsOpen(false);
  };
  const remove = async (template: JournalTemplate) => {
    if (!window.confirm(`Delete “${template.name}”? Existing journal entries will not change.`)) return;
    const result = await deleteJournalTemplate(template.id);
    if (result.error) { setError(result.error.message); return; }
    setTemplates((items) => items.filter((item) => item.id !== template.id));
  };

  return <section className="space-y-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-[#92764c]">Reusable prompts</p><h1 className="mt-1 text-3xl font-semibold">Journal templates</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Templates copy into an entry; editing one never changes past writing.</p></div><Button onClick={() => openCreate()}>New template</Button></div>
    {error && <p role="alert" className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">{error}</p>}
    {templates.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)] p-8 text-center"><h2 className="font-semibold">Start with a gentle prompt</h2><p className="mt-2 text-sm text-[var(--muted-foreground)]">Create a reusable structure for the days when a blank page feels too wide.</p><Button className="mt-4" variant="secondary" onClick={() => openCreate()}>Create template</Button></div> : <div className="space-y-3">{templates.map((template) => <article key={template.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{template.name}</h2>{template.is_default && <span className="rounded-full bg-[#e3eee5] px-2 py-0.5 text-xs font-semibold text-[#477760] dark:bg-[#314a3a] dark:text-[#b8d8c1]">Default</span>}{template.is_favorite && <span className="text-xs text-[#92764c]">Favorite</span>}</div>{template.description && <p className="mt-1 text-sm text-[var(--muted-foreground)]">{template.description}</p>}<p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm text-[var(--muted-foreground)]">{template.content || 'Empty template'}</p></div><div className="flex gap-2"><Button variant="secondary" onClick={() => openEdit(template)}>Edit</Button><Button variant="ghost" onClick={() => openCreate({ name: `${template.name} copy`, description: template.description, content: template.content, isFavorite: template.is_favorite })}>Duplicate</Button><Button variant="danger" onClick={() => void remove(template)}>Delete</Button></div></div></article>)}</div>}
    <Modal isOpen={isOpen} onClose={close} title={editingId ? 'Edit template' : 'New template'}><form onSubmit={save} className="space-y-4"><label className="block text-sm font-medium">Name<input required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]" /></label><label className="block text-sm font-medium">Description <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input maxLength={280} value={draft.description ?? ''} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]" /></label><label className="block text-sm font-medium">Template text<textarea required value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} rows={10} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]" /></label><label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={Boolean(draft.isFavorite)} onChange={(event) => setDraft({ ...draft, isFavorite: event.target.checked })} />Favorite</label><label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={Boolean(draft.isDefault)} onChange={(event) => setDraft({ ...draft, isDefault: event.target.checked })} />Use as my default template</label>{error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}<ModalFooter><Button type="button" variant="secondary" onClick={close}>Cancel</Button><Button type="submit" isLoading={isSaving}>{editingId ? 'Save template' : 'Create template'}</Button></ModalFooter></form></Modal>
  </section>;
}
