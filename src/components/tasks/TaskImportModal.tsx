'use client';

import { useRef, useState } from 'react';
import { Button, Modal, ModalFooter } from '@/components/ui';
import { Select } from '@/components/ui/Select';
import { parseTaskList, type TaskListFormat } from '@/lib/tasks/io';
import { toTaskInput } from '@/components/tasks/TaskFieldsEditor';
import { ImportReviewList, findDuplicates, type ReviewItem } from '@/components/tasks/ImportReviewList';

/** Paste-or-upload task import: a paste step, then an editable review step before anything is saved. */
export type ImportItem = { name: string; effort: number | null; due_date: string | null; tags: string[]; priority: 'low' | 'normal' | 'high' };

export function TaskImportModal({ isOpen, pending, existingNames, onClose, onImport }: { isOpen: boolean; pending: boolean; existingNames: string[]; onClose: () => void; onImport: (items: ImportItem[]) => void }) {
  const [step, setStep] = useState<'paste' | 'review'>('paste');
  const [format, setFormat] = useState<TaskListFormat>('auto');
  const [text, setText] = useState('');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const nextKey = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const duplicates = findDuplicates(items, existingNames);
  const included = items.filter((item, index) => !duplicates[index] && item.value.name.trim());

  const readFile = (file: File) => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv')) setFormat('csv');
    else if (lower.endsWith('.md')) setFormat('md');
    // The app's own export: always one task per line, even when the names look like columns.
    else if (/^remy-tasks.*\.txt$/.test(lower)) setFormat('txt');
    else setFormat('auto');
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const review = () => {
    const parsed = parseTaskList(text, format);
    setErrors(parsed.errors);
    setItems(parsed.items.map((item) => ({ key: nextKey.current++, value: { name: item.name, effort: item.effort ? String(item.effort) : '', due_date: item.due_date ?? '', tags: item.tags ?? [], priority: item.priority ?? 'normal' } })));
    setStep('review');
  };

  return <Modal isOpen={isOpen} onClose={onClose} title={step === 'paste' ? 'Import tasks' : 'Review tasks'}>
    {step === 'paste' ? <>
      <div className="space-y-4">
        <label className="block text-sm font-medium">Format<Select value={format} onChange={(event) => setFormat(event.target.value as TaskListFormat)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3"><option value="auto">Auto-detect</option><option value="txt">Plain text, one per line</option><option value="md">Markdown checklist</option><option value="csv">Spreadsheet (CSV)</option></Select></label>
        <div>
          <input ref={fileRef} type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) readFile(file); event.target.value = ''; }} />
          <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>Choose a file…</Button>
          <span className="ml-2 text-xs text-[var(--muted-foreground)]">or paste below, one task per line</span>
        </div>
        <label className="block text-sm font-medium">Tasks<textarea value={text} onChange={(event) => setText(event.target.value)} rows={8} placeholder={format === 'csv' ? 'name\nBuy milk\nCall plumber' : 'Buy milk\nCall plumber'} className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-sm" /></label>
      </div>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={!text.trim()} onClick={review}>Review</Button>
      </ModalFooter>
    </> : <>
      <div className="space-y-4">
        {errors.length > 0 && <div role="alert" className="rounded-xl border border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"><p className="font-semibold">{errors.length} line{errors.length === 1 ? '' : 's'} skipped</p><ul className="mt-1 space-y-1">{errors.slice(0, 8).map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
        <ImportReviewList items={items} duplicates={duplicates} onChange={(key, value) => setItems((current) => current.map((item) => item.key === key ? { ...item, value } : item))} onRemove={(key) => setItems((current) => current.filter((item) => item.key !== key))} />
      </div>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={() => setStep('paste')}>Back</Button>
        <Button type="button" isLoading={pending} disabled={included.length === 0} onClick={() => onImport(included.map((item) => toTaskInput(item.value)))}>Import {included.length}</Button>
      </ModalFooter>
    </>}
  </Modal>;
}
