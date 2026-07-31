'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { format, parseISO } from 'date-fns';
import type { JournalEntry, JournalAttachment } from '@/types/database';
import {
  upsertJournalEntry,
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

const AUTOSAVE_DELAY_MS = 2000;

export function JournalEditor({
  userId,
  date,
  initialEntry,
  initialAttachments = [],
}: JournalEditorProps) {
  const [content, setContent] = useState(initialEntry?.content_markdown ?? '');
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

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const formattedDate = format(parseISO(date), 'EEEE, MMMM d, yyyy');

  const saveEntry = useCallback(
    async (contentToSave: string, announceSuccess = false) => {
      setIsSaving(true);
      try {
        const result = await upsertJournalEntry(
          userId,
          date,
          contentToSave || null
        );

        if (result.error) {
          addToast('Failed to save entry', 'error');
          return;
        }

        if (result.data) {
          const savedEntry = result.data;
          setEntry(savedEntry);

          if (pendingUploads.length > 0) {
            for (const url of pendingUploads) {
              const attachmentResult = await addJournalAttachment(
                savedEntry.id,
                'image',
                url
              );
              const attachment = attachmentResult.data;
              if (attachment) {
                setAttachments((current) => [...current, attachment]);
              }
            }
            setPendingUploads([]);
          }

          setLastSaved(new Date());
          setHasUnsavedChanges(false);
          if (announceSuccess) {
            addToast('Entry saved', 'success');
          }
        }
      } catch {
        addToast('Failed to save entry', 'error');
      } finally {
        setIsSaving(false);
      }
    },
    [userId, date, pendingUploads, addToast]
  );

  const handleContentChange = useCallback(
    (value: string | undefined) => {
      const newContent = value ?? '';
      setContent(newContent);
      setHasUnsavedChanges(true);

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }

      saveTimeoutRef.current = setTimeout(() => {
        void saveEntry(newContent);
      }, AUTOSAVE_DELAY_MS);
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

  const handleManualSave = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    void saveEntry(content, true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {formattedDate}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {lastSaved ? (
              <>Last saved: {format(lastSaved, 'h:mm a')}</>
            ) : entry ? (
              <>Last updated: {format(parseISO(entry.updated_at), 'h:mm a')}</>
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
        <button
          onClick={handleManualSave}
          disabled={isSaving || !hasUnsavedChanges}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isSaving ? (
            <>
              <Spinner size="sm" className="text-white" />
              Saving...
            </>
          ) : (
            <>
              <SaveIcon className="w-4 h-4" />
              Save
            </>
          )}
        </button>
      </div>

      <div data-color-mode="auto" className="min-h-[400px]">
        <MDEditor
          value={content}
          onChange={handleContentChange}
          preview="live"
          height={400}
          visibleDragbar={false}
          hideToolbar={false}
          enableScroll={true}
          textareaProps={{
            placeholder: 'Write your thoughts for today...',
          }}
        />
      </div>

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
    <div className="h-[400px] bg-gray-100 dark:bg-gray-800 rounded-lg animate-pulse flex items-center justify-center">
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
