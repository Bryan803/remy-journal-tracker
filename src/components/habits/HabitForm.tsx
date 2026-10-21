'use client';

import { Select } from '@/components/ui/Select';
import { parseDecimalInput } from '@/lib/numbers';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type {
  HabitType,
  ScheduleType,
  ScheduleConfig,
  Category,
  TrackerMode,
} from '@/types/database';
import { createHabit, updateHabit } from '@/actions/habits';
import { createCategory } from '@/actions/categories';
import { DEFAULT_CATEGORY_COLORS } from '@/lib/categories';
import { Button } from '@/components/ui';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { HABIT_NAME_MAX, HABIT_DESCRIPTION_MAX, CATEGORY_NAME_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';

interface HabitFormProps {
  habit?: {
    id: string;
    name: string;
    description: string | null;
    type: HabitType;
    target_value: number | null;
    target_unit: string | null;
    increment_step?: number | null;
    allow_over_target?: boolean;
    target_time?: string | null;
    tracker_positive_label?: string;
    tracker_negative_label?: string;
    tracker_mode?: TrackerMode;
    schedule_type: ScheduleType;
    schedule_config: ScheduleConfig;
    category_id: string | null;
    is_private?: boolean;
  };
  categories: Category[];
  onSuccess?: () => void;
  onCancel?: () => void;
}

const HABIT_TYPES: { value: HabitType; label: string; description: string }[] =
  [
    {
      value: 'yes_no',
      label: 'Yes/No',
      description: 'Simple completion checkbox',
    },
    {
      value: 'tracker',
      label: 'Tracker',
      description: 'Log either of two neutral responses without treating No as incomplete',
    },
    {
      value: 'count',
      label: 'Count',
      description: 'Track a numeric goal (e.g., 8 glasses of water)',
    },
    {
      value: 'timed',
      label: 'Timed',
      description: 'Track time spent (e.g., 30 minutes meditation)',
    },
    {
      value: 'time',
      label: 'Clock time',
      description: 'Enter a specific time when logging it (e.g., 06:45 wake-up)',
    },
    {
      value: 'input',
      label: 'Input',
      description: 'Write text or add images (e.g., gratitude journal)',
    },
  ];

const SCHEDULE_TYPES: { value: ScheduleType; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'specific_days', label: 'Specific days' },
  { value: 'times_per_week', label: 'Times per week' },
  { value: 'every_x_days', label: 'Every X days' },
];

const DAYS_OF_WEEK = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

export function HabitForm({
  habit,
  categories,
  onSuccess,
  onCancel,
}: HabitFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isSubmitting = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState(habit?.name ?? '');
  const [description, setDescription] = useState(habit?.description ?? '');
  const [type, setType] = useState<HabitType>(habit?.type ?? 'yes_no');
  const [targetValue, setTargetValue] = useState(habit?.target_value ?? 1);
  const [targetDraft, setTargetDraft] = useState(String(habit?.target_value ?? 1));
  const [targetUnit, setTargetUnit] = useState(habit?.target_unit ?? '');
  const [incrementStep, setIncrementStep] = useState(habit?.increment_step ?? 1);
  const [allowOverTarget, setAllowOverTarget] = useState(habit?.allow_over_target ?? false);
  const [targetTime, setTargetTime] = useState(
    habit?.target_time?.slice(0, 5) ?? ''
  );
  const [trackerPositiveLabel, setTrackerPositiveLabel] = useState(habit?.tracker_positive_label ?? 'Yes');
  const [trackerNegativeLabel, setTrackerNegativeLabel] = useState(habit?.tracker_negative_label ?? 'No');
  const [trackerMode, setTrackerMode] = useState<TrackerMode>(habit?.tracker_mode ?? 'choice');
  const [trackerUnit, setTrackerUnit] = useState(habit?.type === 'tracker' ? habit.target_unit ?? '' : '');
  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    habit?.schedule_type ?? 'daily'
  );
  const [selectedDays, setSelectedDays] = useState<number[]>(
    (habit?.schedule_config as { days?: number[] })?.days ?? [1, 2, 3, 4, 5]
  );
  const [timesPerWeek, setTimesPerWeek] = useState(
    (habit?.schedule_config as { times?: number })?.times ?? 3
  );
  const [everyXDays, setEveryXDays] = useState(
    (habit?.schedule_config as { interval?: number })?.interval ?? 2
  );
  const [everyXDaysStartDate] = useState(
    (habit?.schedule_config as { start_date?: string })?.start_date ??
      new Date().toISOString().split('T')[0]
  );
  const [categoryId, setCategoryId] = useState(habit?.category_id ?? '');
  const [isPrivate, setIsPrivate] = useState(habit?.is_private ?? false);
  const [availableCategories, setAvailableCategories] = useState(categories);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryColor, setCategoryColor] = useState(
    DEFAULT_CATEGORY_COLORS[0]
  );
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const getScheduleConfig = (): ScheduleConfig => {
    switch (scheduleType) {
      case 'daily':
        return {};
      case 'specific_days':
        return { days: selectedDays };
      case 'times_per_week':
        return { times: timesPerWeek };
      case 'every_x_days':
        return {
          interval: everyXDays,
          start_date: everyXDaysStartDate,
        };
      default:
        return {};
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting.current) return;

    setError(null);

    if (!name.trim()) {
      setError('Name is required');
      return;
    }

    if (type === 'time' && !targetTime) {
      setError('Choose a target time for this clock-time habit.');
      return;
    }
    if (type === 'tracker' && trackerMode === 'choice' && (!trackerPositiveLabel.trim() || !trackerNegativeLabel.trim())) {
      setError('Both tracker response labels are required.');
      return;
    }

    isSubmitting.current = true;

    startTransition(async () => {
      try {
        const data = {
          name: name.trim(),
          description: description.trim() || null,
          type,
          target_value:
            type === 'count' || type === 'timed' ? targetValue : null,
          target_unit: type === 'count' ? targetUnit || null : type === 'tracker' && trackerMode === 'number' ? trackerUnit.trim() || null : null,
          increment_step: type === 'count' ? incrementStep : null,
          allow_over_target: type === 'count' || scheduleType === 'times_per_week' ? allowOverTarget : false,
          target_time: type === 'time' ? targetTime : null,
          tracker_positive_label: type === 'tracker' ? trackerPositiveLabel.trim() : null,
          tracker_negative_label: type === 'tracker' ? trackerNegativeLabel.trim() : null,
          tracker_mode: type === 'tracker' ? trackerMode : 'choice',
          schedule_type: scheduleType,
          schedule_config: getScheduleConfig(),
          category_id: categoryId || undefined,
          is_private: isPrivate,
        };

        let result;
        if (habit) {
          result = await updateHabit(habit.id, data);
        } else {
          result = await createHabit(data);
        }

        if (result.error) {
          setError(result.error.message);
          return;
        }

        if (onSuccess) {
          onSuccess();
        } else {
          router.replace(habit ? `/habits/${habit.id}` : '/habits');
        }
      } catch {
        setError('Something went wrong. Please try again.');
      } finally {
        isSubmitting.current = false;
      }
    });
  };

  const toggleDay = (day: number) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  };

  const handleTypeChange = (nextType: HabitType) => {
    setType(nextType);

    if (nextType === 'timed' && targetValue < 60) {
      setTargetValue(60);
      setTargetDraft('60');
    }
  };

  const handleCreateCategory = async () => {
    const name = categoryName.trim();
    if (!name) {
      setCategoryError('Category name is required');
      return;
    }

    setIsCreatingCategory(true);
    setCategoryError(null);

    try {
      const result = await createCategory({ name, color: categoryColor });
      if (result.error || !result.data) {
        setCategoryError(result.error?.message ?? 'Unable to create category');
        return;
      }

      const category = result.data as Category;
      setAvailableCategories((current) =>
        [...current, category].sort((a, b) => a.name.localeCompare(b.name))
      );
      setCategoryId(category.id);
      setCategoryName('');
      setCategoryColor(DEFAULT_CATEGORY_COLORS[0]);
      setIsAddingCategory(false);
    } catch {
      setCategoryError('Unable to create category. Please try again.');
    } finally {
      setIsCreatingCategory(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="habit-name" className="block text-sm font-medium text-[var(--foreground)] mb-1">
          Name *
        </label>
        <AutoTextarea
          id="habit-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={HABIT_NAME_MAX}
          submitOnEnter
          className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          placeholder="e.g., Drink water"
          required
        />
        <p className="mt-1 text-right text-xs text-[var(--muted-foreground)]" aria-live="polite">{name.length}/{HABIT_NAME_MAX}</p>
      </div>

      <div>
        <label htmlFor="habit-description" className="block text-sm font-medium text-[var(--foreground)] mb-1">
          Description
        </label>
        <AutoTextarea
          id="habit-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={HABIT_DESCRIPTION_MAX}
          submitOnEnter
          className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          placeholder="Optional description"
        />
        <p className="mt-1 text-right text-xs text-[var(--muted-foreground)]" aria-live="polite">{description.length}/{HABIT_DESCRIPTION_MAX}</p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3 mb-1">
          <label
            htmlFor="habit-category"
            className="block text-sm font-medium text-[var(--foreground)] mb-1"
          >
            Category
          </label>
          {!isAddingCategory && (
            <button
              type="button"
              onClick={() => setIsAddingCategory(true)}
              className="text-sm font-medium text-[var(--primary)] hover:opacity-80"
            >
              Create a category
            </button>
          )}
        </div>
        <Select
          id="habit-category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <option value="">No category</option>
          {availableCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </Select>

        {isAddingCategory && (
          <div className="mt-3 rounded-xl border border-[var(--border)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-medium text-[var(--foreground)]">
                New category
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddingCategory(false);
                  setCategoryError(null);
                }}
                className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                Cancel
              </button>
            </div>
            <AutoTextarea
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleCreateCategory(); } }}
              maxLength={CATEGORY_NAME_MAX}
              placeholder="Category name"
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            />
            <div className="flex flex-wrap gap-2" aria-label="Category color">
              {DEFAULT_CATEGORY_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setCategoryColor(color)}
                  aria-label={`Use ${color} for the category`}
                  className={`h-7 w-7 rounded-full ${
                    categoryColor === color
                      ? 'ring-2 ring-[var(--ring)] ring-offset-2 ring-offset-[var(--background)]'
                      : ''
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            {categoryError && (
              <p className="text-sm text-red-600 dark:text-red-400">
                {categoryError}
              </p>
            )}
            <Button
              type="button"
              size="sm"
              onClick={handleCreateCategory}
              isLoading={isCreatingCategory}
            >
              Add category
            </Button>
          </div>
        )}
      </div>

      <div>
        <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3">
          <input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} className="mt-1" />
          <span><span className="block text-sm font-medium">Private habit</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Private habits stay out of Home and statistics while locked. Set up a PIN in <a href="/private" className="underline">Private</a> first.</span></span>
        </label>
      </div>

      <fieldset>
        <legend className="mb-2 block text-sm font-medium text-[var(--foreground)]">
          Type — choose one of six
        </legend>
        <div className="grid min-w-0 grid-cols-1 gap-3 overflow-visible sm:grid-cols-2">
          {HABIT_TYPES.map((t) => (
            <label
              key={t.value}
              data-habit-type={t.value}
              className={`flex min-h-20 min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                type === t.value
                  ? 'border-[#6c9a7d] bg-[#e5f0e8] dark:border-[#6c9a7d] dark:bg-[#2e4738]'
                  : 'border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)]'
              }`}
            >
              <input
                type="radio"
                name="type"
                value={t.value}
                checked={type === t.value}
                onChange={() => handleTypeChange(t.value)}
                className="mt-1"
              />
              <div className="min-w-0">
                <div className="font-medium text-[var(--card-foreground)]">
                  {t.label}
                </div>
                <div className="mt-0.5 text-sm leading-5 text-[var(--muted-foreground)]">
                  {t.description}
                </div>
              </div>
            </label>
          ))}
        </div>
        {type === 'time' && (
          <div className="mt-3 rounded-xl bg-[var(--secondary)] px-4 py-4">
            <label
              htmlFor="habit-target-time"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Target time <span aria-hidden="true">*</span>
            </label>
            <input
              id="habit-target-time"
              type="time"
              required
              value={targetTime}
              onChange={(event) => setTargetTime(event.target.value)}
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:max-w-52"
            />
            <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
              Set the time you aim to complete this habit by. The daily card
              will ask when it actually happened.
            </p>
          </div>
        )}
        {type === 'tracker' && (
          <div className="mt-3 grid gap-3 rounded-xl bg-[var(--secondary)] p-4 sm:grid-cols-2">
            <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Tracker mode</legend><div className="mt-2 grid grid-cols-2 gap-2">{(['choice', 'number'] as TrackerMode[]).map((mode) => <button key={mode} type="button" aria-pressed={trackerMode === mode} onClick={() => setTrackerMode(mode)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-semibold aria-pressed:border-[#5f8f70] aria-pressed:bg-[#e3f1e6] dark:aria-pressed:bg-[#294433]">{mode === 'choice' ? 'Choice' : 'Number'}</button>)}</div></fieldset>
            {trackerMode === 'choice' ? <>
            <div>
              <label htmlFor="tracker-positive-label" className="block text-sm font-medium">Positive label</label>
              <input id="tracker-positive-label" value={trackerPositiveLabel} onChange={(event) => setTrackerPositiveLabel(event.target.value)} maxLength={TRACKER_LABEL_MAX} required className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" />
            </div>
            <div>
              <label htmlFor="tracker-negative-label" className="block text-sm font-medium">Negative label</label>
              <input id="tracker-negative-label" value={trackerNegativeLabel} onChange={(event) => setTrackerNegativeLabel(event.target.value)} maxLength={TRACKER_LABEL_MAX} required className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" />
            </div>
            <p className="text-sm text-[var(--muted-foreground)] sm:col-span-2">Either response counts as logged. The answers remain distinct in history and statistics.</p>
            </> : <><label htmlFor="tracker-unit" className="block text-sm font-medium sm:col-span-2">Unit <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input id="tracker-unit" value={trackerUnit} onChange={(event) => setTrackerUnit(event.target.value)} maxLength={TRACKER_LABEL_MAX} placeholder="e.g., kg, °C, mood" className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><p className="text-sm text-[var(--muted-foreground)] sm:col-span-2">Record signed decimal values, including zero. Every saved number counts as a logged day.</p></>}
          </div>
        )}
      </fieldset>

      {type === 'count' && (
        <div className="grid gap-4 rounded-xl bg-[var(--secondary)] p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="habit-count-target" className="block text-sm font-medium text-[var(--foreground)] mb-1">
              Target
            </label>
            <input
              id="habit-count-target"
              type="text"
              inputMode="decimal"
              value={targetDraft}
              onChange={(e) => { setTargetDraft(e.target.value); const parsed = parseDecimalInput(e.target.value); if (parsed !== null) setTargetValue(parsed); }}
              onBlur={() => setTargetDraft(String(targetValue))}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--foreground)] mb-1">
              Unit
            </label>
            <input
              type="text"
              value={targetUnit}
              onChange={(e) => setTargetUnit(e.target.value)}
              maxLength={TRACKER_LABEL_MAX}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              placeholder="e.g., glasses"
            />
          </div>
          <label className="block text-sm font-medium text-[var(--foreground)]">Button step
            <input type="number" min="1" max="10000" step="1" value={incrementStep} onChange={(event) => setIncrementStep(Number(event.target.value))} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" />
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3 sm:col-span-2">
            <input type="checkbox" checked={allowOverTarget} onChange={(event) => setAllowOverTarget(event.target.checked)} className="mt-1" />
            <span><span className="block text-sm font-medium">Allow going over target</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Keep counting past the target and show the extra (e.g. 5 / 3). The habit still completes at the target.</span></span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3 sm:col-span-2">
            <input type="checkbox" checked={allowOverTarget} onChange={(event) => setAllowOverTarget(event.target.checked)} className="mt-1" />
            <span><span className="block text-sm font-medium">Allow going over target</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Keep counting past the target and show the extra (e.g. 5 / 3). The habit still completes at the target.</span></span>
          </label>
        </div>
      )}

      {type === 'timed' && (
        <div>
          <label htmlFor="habit-timed-target" className="block text-sm font-medium text-[var(--foreground)] mb-1">
            Target (minutes)
          </label>
          <input
            id="habit-timed-target"
            type="number"
            min="1"
            value={Math.max(1, Math.floor(targetValue / 60))}
            onChange={(e) =>
              setTargetValue((parseInt(e.target.value) || 1) * 60)
            }
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          />
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
          Schedule
        </label>
        <Select
          value={scheduleType}
          onChange={(e) => setScheduleType(e.target.value as ScheduleType)}
          className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          {SCHEDULE_TYPES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>

      {scheduleType === 'specific_days' && (
        <div>
          <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
            Select days
          </label>
          <div className="flex flex-wrap gap-2">
            {DAYS_OF_WEEK.map((day) => (
              <button
                key={day.value}
                type="button"
                onClick={() => toggleDay(day.value)}
                className={`min-h-11 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors ${
                  selectedDays.includes(day.value)
                    ? 'border-[#6c9a7d] bg-[#e5f0e8] text-[var(--foreground)] dark:bg-[#2e4738]'
                    : 'border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--secondary)]'
                }`}
              >
                {day.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {scheduleType === 'times_per_week' && (
        <div>
          <label className="block text-sm font-medium text-[var(--foreground)] mb-1">
            Times per week
          </label>
          <input
            type="number"
            min="1"
            max="7"
            value={timesPerWeek}
            onChange={(e) => setTimesPerWeek(parseInt(e.target.value) || 1)}
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          />
          <label className="mt-3 flex items-start gap-3 rounded-xl border border-[var(--border)] p-3">
            <input type="checkbox" checked={allowOverTarget} onChange={(event) => setAllowOverTarget(event.target.checked)} className="mt-1" />
            <span><span className="block text-sm font-medium">Count sessions beyond the weekly target</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Keep logging past the quota and show the extra (e.g. 4 / 3 this week) instead of stopping at the target.</span></span>
          </label>
        </div>
      )}

      {scheduleType === 'every_x_days' && (
        <div>
          <label className="block text-sm font-medium text-[var(--foreground)] mb-1">
            Every X days
          </label>
          <input
            type="number"
            min="2"
            value={everyXDays}
            onChange={(e) => setEveryXDays(parseInt(e.target.value) || 2)}
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          />
        </div>
      )}

      <div className="flex gap-3 pt-4">
        {onCancel && (
          <Button
            type="button"
            variant="secondary"
            onClick={onCancel}
            fullWidth
          >
            Cancel
          </Button>
        )}
        <Button type="submit" isLoading={isPending} fullWidth>
          {habit ? 'Update Habit' : 'Create Habit'}
        </Button>
      </div>
    </form>
  );
}
