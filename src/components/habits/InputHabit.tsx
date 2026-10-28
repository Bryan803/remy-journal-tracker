'use client';

import { useEffect, useState, useRef, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion, updateHabitCompletionNote } from '@/lib/habits/completions';
import {
  createSignedJournalImageUrl,
  uploadJournalImage,
} from '@/lib/storage/journal';
import { CameraIcon, CheckCircleIcon, PlusIcon } from './icons';
import { Button, buttonClass } from '@/components/ui';
import { NoteToggle } from '@/components/entry-notes/EntryCardHeader';
import { EntryNoteEditor } from '@/components/entry-notes/EntryNoteEditor';

interface InputHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  userId: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
}

export function InputHabit({
  habit,
  completion,
  dateKey,
  userId,
  onUpdate,
  flat = false,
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
      className={`transition-all ${
        flat
          ? `rounded-2xl border p-3 ${isCompleted ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}`
          : `rounded-2xl border p-4 ${
              isCompleted
                ? 'border-[var(--done-border)] bg-[var(--done-soft)]'
                : 'border-[var(--border)] bg-[var(--card)]'
            }`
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
            <CheckCircleIcon className="h-5 w-5 shrink-0 text-[var(--success)]" />
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((value) => !value)}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? `Hide entry for ${habit.name}` : `Add entry for ${habit.name}`}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary)] transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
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
            className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-transparent focus:ring-2 focus:ring-[var(--ring)]"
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
                type="button"
                onClick={handleRemoveImage}
                className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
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
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className={buttonClass('secondary', 'sm')}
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
