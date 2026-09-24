'use client';

import { Select } from '@/components/ui/Select';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { format, parseISO } from 'date-fns';
import type { JournalEntry, JournalAttachment } from '@/types/database';
import type { JournalTemplate } from '@/types/database';
import {
  upsertJournalEntry,
  deleteJournalEntry,
  addAttachment as addJournalAttachment,
} from '@/actions/journal';
import { createJournalTemplate } from '@/actions/journal-templates';
import { AttachmentGrid } from './AttachmentGrid';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import '@uiw/react-md-editor/markdown-editor.css';
import '@uiw/react-markdown-preview/markdown.css';

const MDEditor = dynamic(
  () => import('@uiw/react-md-editor').then((mod) => mod.default),
  { ssr: false, loading: () => <EditorSkeleton /> }
);

interface JournalEditorProps {
  userId: string;
  date: string;
  initialEntry: JournalEntry | null;
  initialAttachments?: JournalAttachment[];
  templates?: JournalTemplate[];
}

const AUTOSAVE_DELAY_MS = 5000;

export function JournalEditor({
  userId,
  date,
  initialEntry,
  initialAttachments = [],
  templates = [],
}: JournalEditorProps) {
  const [content, setContent] = useState(initialEntry?.content_markdown ?? '');
  const [isPrivate, setIsPrivate] = useState(initialEntry?.is_private ?? false);
  const [entry, setEntry] = useState<JournalEntry | null>(
    initialEntry ?? null
  );
  const [attachments, setAttachments] =
    useState<JournalAttachment[]>(initialAttachments);
  const [pendingUploads, setPendingUploads] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const { addToast } = useToast();
  const router = useRouter();
  const { resolvedTheme } = useTheme();

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedContentRef = useRef(initialEntry?.content_markdown ?? '');

  const formattedDate = format(parseISO(date), 'EEEE, d MMMM yyyy');

  const saveEntry = useCallback(
    async (
      contentToSave: string,
      announceSuccess = false
    ): Promise<boolean> => {
      setIsSaving(true);
      try {
        const isEmptyEntry =
          contentToSave.trim().length === 0 &&
          attachments.length === 0 &&
          pendingUploads.length === 0;

        if (isEmptyEntry) {
          if (entry) {
            const deleteResult = await deleteJournalEntry(entry.id);
            if (deleteResult.error) {
              addToast('Failed to remove empty entry', 'error');
              return false;
            }
            setEntry(null);
            setLastSaved(new Date());
          }
          setHasUnsavedChanges(false);
          return true;
        }

        const result = isPrivate
          ? await upsertJournalEntry(userId, date, contentToSave || null, true)
          : await upsertJournalEntry(userId, date, contentToSave || null);

        if (result.error) {
          addToast('Failed to save entry', 'error');
          return false;
        }

        if (result.data) {
          const savedEntry = result.data;
          setEntry(savedEntry);

          const savedAttachments: JournalAttachment[] = [];
          const failedUploads: string[] = [];
          if (pendingUploads.length > 0) {
            for (const url of pendingUploads) {
              const attachmentResult = await addJournalAttachment(
                savedEntry.id,
                'image',
                url
              );
              const attachment = attachmentResult.data;
              if (attachment) {
                savedAttachments.push(attachment);
              } else {
                failedUploads.push(url);
              }
            }

            if (savedAttachments.length > 0) {
              setAttachments((current) => [
                ...current,
                ...savedAttachments,
              ]);
            }
            setPendingUploads(failedUploads);
          }

          setLastSaved(new Date());
          setHasUnsavedChanges(false);
          lastSavedContentRef.current = contentToSave;

          if (failedUploads.length > 0) {
            addToast('Entry saved, but an attachment could not be saved', 'error');
            return false;
          }

          if (announceSuccess) {
            addToast('Entry saved', 'success');
          }
          return true;
        }

        addToast('Failed to save entry', 'error');
        return false;
      } catch {
        addToast('Failed to save entry', 'error');
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [userId, date, entry, attachments.length, pendingUploads, addToast, isPrivate]
  );

  const handleContentChange = useCallback(
    (value: string | undefined) => {
      const newContent = value ?? '';
      setContent(newContent);
      const changed = newContent !== lastSavedContentRef.current;
      setHasUnsavedChanges(changed);

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }

      if (changed) {
        saveTimeoutRef.current = setTimeout(() => {
          void saveEntry(newContent);
        }, AUTOSAVE_DELAY_MS);
      }
    },
    [saveEntry]
  );

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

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

  const clearPendingAutosave = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
  };

  const replaceContent = (nextContent: string) => {
    clearPendingAutosave();
    setContent(nextContent);
    setHasUnsavedChanges(nextContent !== lastSavedContentRef.current);
  };

  const applyTemplate = (mode: 'replace' | 'append') => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    if (mode === 'replace' && content.trim() && !window.confirm('Replace the current draft with this template? Your unsaved text will be removed.')) return;
    replaceContent(mode === 'append' && content.trim() ? `${content}\n\n${template.content}` : template.content);
  };

  const useDefaultTemplate = () => {
    const defaultTemplate = templates.find((item) => item.is_default);
    if (!defaultTemplate) return;
    setSelectedTemplateId(defaultTemplate.id);
    if (content.trim() && !window.confirm('Replace the current draft with your default template? Your unsaved text will be removed.')) return;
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
    clearPendingAutosave();
    await saveEntry(content, true);
  };

  const handleDone = async () => {
    clearPendingAutosave();

    const needsSave =
      !entry ||
      hasUnsavedChanges ||
      pendingUploads.length > 0 ||
      (content.trim().length === 0 && attachments.length === 0);
    if (needsSave) {
      const saved = await saveEntry(content);
      if (!saved) return;
    }

    if (content.trim().length === 0 && attachments.length === 0) {
      router.push('/journal');
    } else {
      router.push(`/journal/${date}`);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">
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
              <span className="ml-2 text-yellow-600 dark:text-yellow-500">
                (Unsaved changes)
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleManualSave()}
            disabled={
              isSaving ||
              (!hasUnsavedChanges && pendingUploads.length === 0)
            }
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-4 py-2 text-sm font-medium text-[var(--secondary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <SaveIcon className="w-4 h-4" />
            Save
          </button>
          <button
            onClick={() => void handleDone()}
            disabled={isSaving}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <Spinner size="sm" className="text-white" />
                Saving...
              </>
            ) : (
              <>
                <DoneIcon className="w-4 h-4" />
                Done
              </>
            )}
          </button>
        </div>
      </div>

      <div data-color-mode={resolvedTheme === 'dark' || resolvedTheme === 'peach-blossom' ? 'dark' : 'light'} className="journal-editor min-h-[460px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
        <MDEditor
          value={content}
          onChange={handleContentChange}
          preview="live"
          height={460}
          visibleDragbar={false}
          hideToolbar={false}
          enableScroll={true}
          textareaProps={{
            placeholder: 'Write your thoughts for today...',
          }}
        />
      </div>

      <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-sm">
        <input type="checkbox" checked={isPrivate} onChange={(event) => { setIsPrivate(event.target.checked); setHasUnsavedChanges(true); }} className="mt-1" />
        <span><span className="font-medium">Private entry</span><span className="mt-1 block text-[var(--muted-foreground)]">Private entries do not appear in previews or search while locked. Set up a PIN in <a href="/private" className="underline">Private</a> first.</span></span>
      </label>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]" aria-labelledby="template-tools-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 id="template-tools-title" className="font-semibold">Templates</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Copy a prompt into this entry. Templates never update saved writing.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { if (!content.trim() || window.confirm('Clear the current draft? Your unsaved text will be removed.')) replaceContent(''); }} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Start blank</button>{templates.some((template) => template.is_default) && <button type="button" onClick={useDefaultTemplate} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[#477760] hover:bg-[#e3eee5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] dark:text-[#b8d8c1] dark:hover:bg-[#314a3a]">Use default</button>}</div></div>
        {templates.length > 0 ? <div className="mt-4 flex flex-col gap-3 sm:flex-row"><label className="sr-only" htmlFor="journal-template">Choose a template</label><Select id="journal-template" value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"><option value="">Choose a template</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}{template.is_default ? ' (Default)' : ''}</option>)}</Select><div className="flex gap-2"><button type="button" disabled={!selectedTemplateId} onClick={() => applyTemplate('append')} className="min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Append</button><button type="button" disabled={!selectedTemplateId} onClick={() => applyTemplate('replace')} className="min-h-11 rounded-xl bg-[var(--primary)] px-3 text-sm font-semibold text-[var(--primary-foreground)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Replace</button></div></div> : <p className="mt-4 text-sm text-[var(--muted-foreground)]">No templates yet. Create one in Settings.</p>}
        <div className="mt-4 border-t border-[var(--border)] pt-4"><label htmlFor="save-template-name" className="text-sm font-medium">Save this draft as a template</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="save-template-name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={120} placeholder="Template name" className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]" /><button type="button" disabled={isSavingTemplate} onClick={() => void saveCurrentAsTemplate()} className="min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{isSavingTemplate ? 'Saving…' : 'Save template'}</button></div></div>
      </section>

      <AttachmentGrid
        entryId={entry?.id ?? null}
        userId={userId}
        attachments={attachments}
        onAttachmentsChange={setAttachments}
        pendingUploads={pendingUploads}
        onPendingUploadsChange={setPendingUploads}
      />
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

function SaveIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4"
      />
    </svg>
  );
}

function DoneIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M5 13l4 4L19 7"
      />
    </svg>
  );
}
