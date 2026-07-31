'use client';

import { useEffect, useState, useRef, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import {
  createSignedJournalImageUrl,
  uploadJournalImage,
} from '@/lib/storage/journal';
import {
  CheckCircleIcon,
  CameraIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from './icons';
import { Button } from '@/components/ui';

interface InputHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  date: Date;
  userId: string;
  onUpdate?: () => void;
}

export function InputHabit({
  habit,
  completion,
  date,
  userId,
  onUpdate,
}: InputHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [isExpanded, setIsExpanded] = useState(false);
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
        await recordCompletion({
          habitId: habit.id,
          date,
          completed: true,
          inputText: inputText || undefined,
          inputImageUrl: imagePath || undefined,
        });
        setIsExpanded(false);
        onUpdate?.();
      } catch (error) {
        console.error('Failed to save input:', error);
      }
    });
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
      className={`rounded-lg border transition-all ${
        isCompleted
          ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
          : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full p-4 flex items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {habit.categories && (
            <span
              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: habit.categories.color }}
            />
          )}
          <span className="font-medium text-gray-900 dark:text-white truncate">
            {habit.name}
          </span>
          {isCompleted && (
            <CheckCircleIcon className="w-5 h-5 text-green-600 dark:text-green-500 flex-shrink-0" />
          )}
        </div>
        {isExpanded ? (
          <ChevronUpIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
        ) : (
          <ChevronDownIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
        )}
      </button>

      {isExpanded && (
        <div className="px-4 pb-4 space-y-4">
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={habit.description ?? 'Enter your response...'}
            className="w-full p-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white placeholder-gray-500 focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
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
              className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 transition-colors"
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
            <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                Previous entry:
              </p>
              <p className="text-sm text-gray-700 dark:text-gray-300 italic">
                {completion.input_text}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
