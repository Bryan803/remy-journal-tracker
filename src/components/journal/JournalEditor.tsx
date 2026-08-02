'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { format, parseISO } from 'date-fns';
import type { JournalEntry, JournalAttachment } from '@/types/database';
import {
  upsertJournalEntry,
  deleteJournalEntry,
  addAttachment as addJournalAttachment,
} from '@/actions/journal';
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
}

const AUTOSAVE_DELAY_MS = 5000;

export function JournalEditor({
  userId,
  date,
  initialEntry,
  initialAttachments = [],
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

      <div data-color-mode={resolvedTheme === 'dark' ? 'dark' : 'light'} className="journal-editor min-h-[460px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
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
