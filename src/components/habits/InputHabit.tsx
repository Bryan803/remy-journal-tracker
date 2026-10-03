'use client';

import { useEffect, useState, useRef, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion, updateHabitCompletionNote } from '@/lib/habits/completions';
import {
  createSignedJournalImageUrl,
  uploadJournalImage,
} from '@/lib/storage/journal';
import { CameraIcon, CheckCircleIcon, PlusIcon } from './icons';
import { Button } from '@/components/ui';
import { NoteToggle } from '@/components/entry-notes/EntryCardHeader';
import { EntryNoteEditor } from '@/components/entry-notes/EntryNoteEditor';

interface InputHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  userId: string;
  onUpdate?: (completion?: HabitCompletion) => void;
}

export function InputHabit({
  habit,
  completion,
  dateKey,
  userId,
  onUpdate,
}: InputHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [isExpanded, setIsExpanded] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [inputText, setInputText] = useState(completion?.input_text ?? '');
  const [imagePath, setImagePath] = useState(completion?.input_image_url ?? '');
  const [imageUrl, setImageUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isCompleted = !!(completion?.completed || inputText || imagePath);

  useEffect(() => {
    if (!imagePath) return;

    void createSignedJournalImageUrl(imagePath).then((image) => {
      setImageUrl(image?.signedUrl ?? '');
    });
  }, [imagePath]);

  const handleSave = () => {
    if (!inputText && !imageUrl) return;

    startTransition(async () => {
      try {
        const result = await recordCompletion({
          habitId: habit.id,
          dateKey,
          completed: true,
          inputText: inputText || undefined,
          inputImageUrl: imagePath || undefined,
        });
        if (result.error) {
          throw result.error;
        }
        setIsExpanded(false);
        onUpdate?.(result.data as HabitCompletion);
      } catch (error) {
        console.error('Failed to save input:', error);
      }
    });
  };

  const handleSaveNote = async (note: string) => {
    const result = await updateHabitCompletionNote(habit.id, dateKey, note);
    if (result.error || !result.data) throw result.error ?? new Error('Could not save note.');
    onUpdate?.(result.data as HabitCompletion);
    return (result.data as HabitCompletion).note ?? null;
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const result = await uploadJournalImage(file, userId);
      if (result.data) {
        setImagePath(result.data.path);
        setImageUrl(result.data.signedUrl);
      } else if (result.error) {
        console.error('Failed to upload image:', result.error);
      }
    } catch (error) {
      console.error('Failed to upload image:', error);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = () => {
    setImagePath('');
    setImageUrl('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div
      data-testid={`habit-input-${habit.id}`}
      className={`rounded-2xl border p-4 transition-all ${
        isCompleted
          ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]'
          : 'border-[var(--border)] bg-[var(--card)]'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      {/* Centered title + add button. */}
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex items-center justify-center gap-2">
          {habit.categories && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: habit.categories.color }}
            />
          )}
          <span className="font-medium text-[var(--card-foreground)]">
            {habit.name}
          </span>
          {isCompleted && (
            <CheckCircleIcon className="h-5 w-5 shrink-0 text-[#4f8a65] dark:text-[#9bc7a9]" />
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((value) => !value)}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? `Hide entry for ${habit.name}` : `Add entry for ${habit.name}`}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#e3eee5] text-[#477760] transition-colors hover:bg-[#d4e7d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] dark:bg-[#314a3a] dark:text-[#b8d8c1] dark:hover:bg-[#3c5c48]"
        >
          <PlusIcon className={`h-6 w-6 transition-transform ${isExpanded ? 'rotate-45' : ''}`} />
        </button>
      </div>

      {/* Note toggle sits below the add button. */}
      <div className="mt-3 flex justify-center">
        <NoteToggle
          hasNote={Boolean(completion?.note)}
          open={noteOpen}
          onToggle={() => setNoteOpen((value) => !value)}
        />
      </div>

      {/* Note editor stays inside the card. */}
      <EntryNoteEditor
        label={habit.name}
        initialNote={completion?.note}
        open={noteOpen}
        onSave={handleSaveNote}
      />

      {isExpanded && (
        <div className="mt-4 space-y-4">
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={habit.description ?? 'Enter your response...'}
            className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-transparent focus:ring-2 focus:ring-[#8fb2a0]"
            rows={3}
          />

          {imageUrl && (
            <div className="relative">
              {/* User-uploaded storage URLs are compressed at upload time. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Uploaded"
                className="w-full max-h-48 object-cover rounded-lg"
              />
              <button
                onClick={handleRemoveImage}
                className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors"
                aria-label="Remove image"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          <div className="flex items-center gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex items-center gap-2 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--secondary-foreground)] transition-colors hover:bg-[#ded8cb] disabled:opacity-50 dark:hover:bg-[#445047]"
            >
              <CameraIcon className="w-5 h-5" />
              {isUploading ? 'Uploading...' : 'Add Image'}
            </button>
            <div className="flex-1" />
            <Button
              onClick={handleSave}
              disabled={isPending || (!inputText && !imageUrl)}
              isLoading={isPending}
              size="sm"
            >
              Save
            </Button>
          </div>

          {completion?.input_text && completion.input_text !== inputText && (
            <div className="border-t border-[var(--border)] pt-2">
              <p className="mb-1 text-xs text-[var(--muted-foreground)]">
                Previous entry:
              </p>
              <p className="text-sm italic text-[var(--muted-foreground)]">
                {completion.input_text}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
