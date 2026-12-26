'use client';

import { Select } from '@/components/ui/Select';

import { useState, useEffect, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import type { JournalEntry, JournalAttachment } from '@/types/database';
import type { JournalTemplate } from '@/types/database';
import { createJournalTemplate } from '@/actions/journal-templates';
import { AttachmentGrid } from './AttachmentGrid';
import { getJournalDraft, hasUnsavedChanges as draftHasUnsavedChanges } from './journalDraft';
import { Button } from '@/components/ui';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { strokeIcon } from '@/components/ui/strokeIcon';

const SaveIcon = strokeIcon('M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4');
const DoneIcon = strokeIcon('M5 13l4 4L19 7');

const MarkdownEditor = dynamic(
  () => import('./editor/LiveMarkdownEditor'),
  { ssr: false, loading: () => <EditorSkeleton /> }
);

interface JournalEditorProps {
  userId: string;
  date: string;
  initialEntry: JournalEntry | null;
  initialAttachments?: JournalAttachment[];
  templates?: JournalTemplate[];
}

export function JournalEditor({
  userId,
  date,
  initialEntry,
  initialAttachments = [],
  templates = [],
}: JournalEditorProps) {
  const [draft] = useState(() => getJournalDraft(userId, date, initialEntry, initialAttachments));
  const state = useSyncExternalStore(draft.subscribe, draft.get, draft.get);
  const { content, isPrivate, entry, attachments, pendingUploads, isSaving, lastSaved } = state;
  const hasUnsavedChanges = draftHasUnsavedChanges(state);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const { addToast } = useToast();
  const router = useRouter();

  const formattedDate = format(parseISO(date), 'EEEE, d MMMM yyyy');

  useEffect(() => draft.open((message) => addToast(message, 'error')), [draft, addToast]);

  // Mobile browsers may never unload a page they put away.
  useEffect(() => {
    const save = () => { void draft.flush(); };
    const saveWhenHidden = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', saveWhenHidden);
    };
  }, [draft]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const replaceContent = (nextContent: string) => draft.change({ content: nextContent });

  const applyTemplate = (mode: 'replace' | 'append') => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    if (mode === 'replace' && content.trim() && !window.confirm('Replace this entry with the template? Everything written for this day will be removed.')) return;
    replaceContent(mode === 'append' && content.trim() ? `${content}\n\n${template.content}` : template.content);
  };

  const useDefaultTemplate = () => {
    const defaultTemplate = templates.find((item) => item.is_default);
    if (!defaultTemplate) return;
    setSelectedTemplateId(defaultTemplate.id);
    if (content.trim() && !window.confirm('Replace this entry with your default template? Everything written for this day will be removed.')) return;
    replaceContent(defaultTemplate.content);
  };

  const saveCurrentAsTemplate = async () => {
    if (!templateName.trim()) { addToast('Give the template a name first', 'error'); return; }
    setIsSavingTemplate(true);
    const result = await createJournalTemplate({ name: templateName, content });
    setIsSavingTemplate(false);
    if (result.error) { addToast(result.error.message, 'error'); return; }
    setTemplateName('');
    addToast('Template saved', 'success');
  };

  const handleManualSave = async () => {
    if (await draft.flush() && draft.get().entry) addToast('Entry saved', 'success');
  };

  const handleDone = async () => {
    if (!(await draft.flush({ removeBlank: true }))) return;
    router.push(draft.get().entry ? `/journal/${date}` : '/journal');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">
            {formattedDate}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {lastSaved ? (
              <>Last saved: {format(lastSaved, 'HH:mm')}</>
            ) : entry ? (
              <>Last updated: {format(parseISO(entry.updated_at), 'HH:mm')}</>
            ) : (
              'New entry'
            )}
            {hasUnsavedChanges && (
              <span className="ml-2 text-[var(--warning)]">
                (Unsaved changes)
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleManualSave()}
            disabled={isSaving || (!hasUnsavedChanges && pendingUploads.length === 0)}
          >
            <SaveIcon className="w-4 h-4" />
            Save
          </Button>
          <Button type="button" onClick={() => void handleDone()} isLoading={isSaving}>
            {isSaving ? 'Saving...' : <><DoneIcon className="w-4 h-4" /> Done</>}
          </Button>
        </div>
      </div>

      <div className="journal-editor min-h-[460px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
        <MarkdownEditor
          value={content}
          onChange={(value: string) => draft.change({ content: value })}
          placeholder="Write your thoughts for today..."
        />
      </div>

      {/* Private / Templates / Attachments tucked under a collapsible row so the writing area leads (decision 2). */}
      <details className="group rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
          Entry details
          <span className="text-[var(--muted-foreground)] transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
        </summary>
        <div className="space-y-6 border-t border-[var(--border)] p-4">
      <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-sm">
        <input type="checkbox" checked={isPrivate} onChange={(event) => draft.change({ isPrivate: event.target.checked })} className="mt-1" />
        <span><span className="font-medium">Private entry</span><span className="mt-1 block text-[var(--muted-foreground)]">Private entries do not appear in previews or search while locked. Set up a PIN in <a href="/private" className="text-[var(--primary-text)] underline">Private</a> first.</span></span>
      </label>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]" aria-labelledby="template-tools-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 id="template-tools-title" className="font-semibold">Templates</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Copy a prompt into this entry. Templates never update saved writing.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { if (!content.trim() || window.confirm('Clear this entry? Everything written for this day will be removed.')) replaceContent(''); }} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Start blank</button>{templates.some((template) => template.is_default) && <button type="button" onClick={useDefaultTemplate} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Use default</button>}</div></div>
        {templates.length > 0 ? <div className="mt-4 flex flex-col gap-3 sm:flex-row"><label className="sr-only" htmlFor="journal-template">Choose a template</label><Select id="journal-template" value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"><option value="">Choose a template</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}{template.is_default ? ' (Default)' : ''}</option>)}</Select><div className="flex gap-2"><button type="button" disabled={!selectedTemplateId} onClick={() => applyTemplate('append')} className="min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Append</button><button type="button" disabled={!selectedTemplateId} onClick={() => applyTemplate('replace')} className="min-h-11 rounded-xl bg-[var(--primary)] px-3 text-sm font-semibold text-[var(--primary-foreground)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Replace</button></div></div> : <p className="mt-4 text-sm text-[var(--muted-foreground)]">No templates yet. Create one in Settings.</p>}
        <div className="mt-4 border-t border-[var(--border)] pt-4"><label htmlFor="save-template-name" className="text-sm font-medium">Save this draft as a template</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="save-template-name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={120} placeholder="Template name" className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]" /><button type="button" disabled={isSavingTemplate} onClick={() => void saveCurrentAsTemplate()} className="min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{isSavingTemplate ? 'Saving…' : 'Save template'}</button></div></div>
      </section>

      <AttachmentGrid
        entryId={entry?.id ?? null}
        userId={userId}
        entryDate={date}
        attachments={attachments}
        onAttachmentsChange={(next) => draft.change({ attachments: next })}
        pendingUploads={pendingUploads}
        onPendingUploadsChange={(images) => {
          const attached = new Set(draft.get().attachments.map((attachment) => attachment.url));
          draft.change({ pendingUploads: images.filter((image) => !attached.has(image.path)) });
        }}
        onUploadingChange={(isUploading) => draft.change({ isUploading })}
      />
        </div>
      </details>
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div className="flex h-[460px] items-center justify-center rounded-2xl bg-[var(--secondary)] animate-pulse">
      <Spinner size="lg" />
    </div>
  );
}
