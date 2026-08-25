'use client';

import { useState, useTransition } from 'react';
import { deleteQuote, saveQuote, setQuoteEnabled } from '@/actions/quotes';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { Quote } from '@/types/database';

const emptyDraft = { excerpt: '', author: '', source: '', isEnabled: true };

export function QuoteLibraryManager({ initialQuotes }: { initialQuotes: Quote[] }) {
  const [quotes, setQuotes] = useState(initialQuotes);
  const [draft, setDraft] = useState(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, startTransition] = useTransition();

  const close = () => { setOpen(false); setEditingId(null); setDraft(emptyDraft); setMessage(''); };
  const begin = (quote?: Quote) => {
    setEditingId(quote?.id ?? null);
    setDraft(quote ? { excerpt: quote.excerpt, author: quote.author ?? '', source: quote.source ?? '', isEnabled: quote.is_enabled } : emptyDraft);
    setMessage(''); setOpen(true);
  };
  const submit = () => startTransition(async () => {
    const result = await saveQuote(draft, editingId ?? undefined);
    if (result.error || !result.data) { setMessage(result.error?.message ?? 'The quote could not be saved.'); return; }
    setQuotes((items) => editingId ? items.map((item) => item.id === result.data!.id ? result.data! : item) : [result.data!, ...items]);
    close();
  });
  const toggle = (quote: Quote) => startTransition(async () => {
    const result = await setQuoteEnabled(quote.id, !quote.is_enabled);
    if (result.data) setQuotes((items) => items.map((item) => item.id === quote.id ? result.data! : item));
  });
  const remove = (quote: Quote) => {
    if (!window.confirm('Delete this quote? This cannot be undone.')) return;
    startTransition(async () => {
    const result = await deleteQuote(quote.id);
    if (!result.error) setQuotes((items) => items.filter((item) => item.id !== quote.id));
    });
  };

  return <div><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-[var(--accent)]">A line for the day</p><h1 className="mt-1 text-3xl font-semibold">Quote library</h1><p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">Home chooses one enabled quote on each visit. Disable a quote to keep it without showing it.</p></div><Button onClick={() => begin()}>New quote</Button></div>
    <div className="mt-6 space-y-3">{quotes.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/50 p-7 text-center"><p className="font-semibold">Your library is empty</p><p className="mt-2 text-sm text-[var(--muted-foreground)]">Home will use the built-in fallback until you add and enable a quote.</p></div> : quotes.map((quote) => <article key={quote.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${quote.is_enabled ? 'bg-[var(--success-soft)] text-[var(--success)]' : 'bg-[var(--secondary)] text-[var(--muted-foreground)]'}`}>{quote.is_enabled ? 'Enabled' : 'Disabled'}</span></div><blockquote className="mt-3 whitespace-pre-wrap text-base leading-7">“{quote.excerpt}”</blockquote>{(quote.author || quote.source) && <p className="mt-2 text-sm text-[var(--muted-foreground)]">— {[quote.author, quote.source].filter(Boolean).join(', ')}</p>}</div><div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => void toggle(quote)}>{quote.is_enabled ? 'Disable' : 'Enable'}</Button><Button variant="ghost" onClick={() => begin(quote)}>Edit</Button><Button variant="danger" onClick={() => void remove(quote)}>Delete</Button></div></div></article>)}</div>
    <Modal isOpen={open} onClose={close} title={editingId ? 'Edit quote' : 'New quote'}><form onSubmit={(event) => { event.preventDefault(); submit(); }}><div className="space-y-4"><label className="block text-sm font-medium">Excerpt<textarea autoFocus required maxLength={600} rows={7} value={draft.excerpt} onChange={(event) => setDraft({ ...draft, excerpt: event.target.value })} aria-describedby="quote-count" className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" /></label><p id="quote-count" className="-mt-3 text-right text-xs text-[var(--muted-foreground)]">{draft.excerpt.length}/600</p><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Author <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input maxLength={160} value={draft.author} onChange={(event) => setDraft({ ...draft, author: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="text-sm font-medium">Source <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input maxLength={240} value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label></div><label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={draft.isEnabled} onChange={(event) => setDraft({ ...draft, isEnabled: event.target.checked })} />Enabled on Home</label>{message && <p role="alert" className="text-sm text-[var(--danger)]">{message}</p>}</div><ModalFooter><Button type="button" variant="secondary" onClick={close} disabled={pending}>Cancel</Button><Button type="submit" isLoading={pending} disabled={!draft.excerpt.trim() || draft.excerpt.length > 600}>{editingId ? 'Save quote' : 'Add quote'}</Button></ModalFooter></form></Modal>
  </div>;
}
