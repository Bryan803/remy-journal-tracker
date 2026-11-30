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
import { scheduleSupportsCarryOver } from '@/lib/habits/carry-over';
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
    carry_over?: boolean;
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
  /** Destructive action for Edit (e.g. <DeleteHabitButton>), rendered in a danger section at the bottom. */
  dangerZone?: React.ReactNode;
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

// One shared section wrapper so every group reads with a sans title (plan rules 3, 4).
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-base font-semibold text-[var(--foreground)]">{title}</h2>
      {children}
    </section>
  );
}

export function HabitForm({
  habit,
  categories,
  onSuccess,
  onCancel,
  dangerZone,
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
  const [carryOver, setCarryOver] = useState(habit?.carry_over ?? false);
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
          carry_over: scheduleSupportsCarryOver(scheduleType) ? carryOver : false,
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

  const fieldClass =
    'field-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

  return (
    <form onSubmit={handleSubmit} className="space-y-8 pb-24 sm:pb-0">
      {error && (
        <div role="alert" className="rounded-xl border border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
          {error}
        </div>
      )}

      <Section title="Name & category">
        <div>
          <label htmlFor="habit-name" className="mb-1 block text-sm font-medium text-[var(--foreground)]">
            Name *
          </label>
          <AutoTextarea
            id="habit-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={HABIT_NAME_MAX}
            submitOnEnter
            className={fieldClass}
            placeholder="e.g., Drink water"
            required
          />
          <p className="mt-1 text-right text-xs text-[var(--muted-foreground)]" aria-live="polite">{name.length}/{HABIT_NAME_MAX}</p>
        </div>

        <div>
          <label htmlFor="habit-description" className="mb-1 block text-sm font-medium text-[var(--foreground)]">
            Description
          </label>
          <AutoTextarea
            id="habit-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={HABIT_DESCRIPTION_MAX}
            submitOnEnter
            className={fieldClass}
            placeholder="Optional description"
          />
          <p className="mt-1 text-right text-xs text-[var(--muted-foreground)]" aria-live="polite">{description.length}/{HABIT_DESCRIPTION_MAX}</p>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-3">
            <label htmlFor="habit-category" className="block text-sm font-medium text-[var(--foreground)]">
              Category
            </label>
            {!isAddingCategory && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsAddingCategory(true)}>
                Create a category
              </Button>
            )}
          </div>
          <Select
            id="habit-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={fieldClass}
          >
            <option value="">No category</option>
            {availableCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </Select>

          {isAddingCategory && (
            <div className="mt-3 space-y-3 rounded-xl border border-[var(--border)] p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium text-[var(--foreground)]">New category</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIsAddingCategory(false);
                    setCategoryError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
              <AutoTextarea
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleCreateCategory(); } }}
                maxLength={CATEGORY_NAME_MAX}
                placeholder="Category name"
                className={fieldClass}
              />
              <div className="flex flex-wrap gap-2" aria-label="Category color">
                {DEFAULT_CATEGORY_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setCategoryColor(color)}
                    aria-label={`Use ${color} for the category`}
                    className={`h-9 w-9 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                      categoryColor === color
                        ? 'ring-2 ring-[var(--ring)] ring-offset-2 ring-offset-[var(--background)]'
                        : ''
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
              {categoryError && (
                <p role="alert" className="text-sm text-[var(--danger)]">{categoryError}</p>
              )}
              <Button type="button" size="sm" onClick={handleCreateCategory} isLoading={isCreatingCategory}>
                Add category
              </Button>
            </div>
          )}
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3">
          <input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} className="mt-1" />
          <span><span className="block text-sm font-medium">Private habit</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Private habits stay out of Home and statistics while locked. Set up a PIN in <a href="/private" className="text-[var(--primary-text)] underline">Private</a> first.</span></span>
        </label>
      </Section>

      <Section title="Type">
        <fieldset>
          <legend className="sr-only">Type — choose one of six</legend>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {HABIT_TYPES.map((t) => (
              <label
                key={t.value}
                data-habit-type={t.value}
                className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  type === t.value
                    ? 'border-[color:color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--primary-soft)]'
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
                  <div className="font-medium text-[var(--card-foreground)]">{t.label}</div>
                  <div className="mt-0.5 text-sm leading-5 text-[var(--muted-foreground)]">{t.description}</div>
                </div>
              </label>
            ))}
          </div>
          {type === 'time' && (
            <div className="mt-3 rounded-xl bg-[var(--secondary)] px-4 py-4">
              <label htmlFor="habit-target-time" className="block text-sm font-medium text-[var(--foreground)]">
                Target time <span aria-hidden="true">*</span>
              </label>
              <input
                id="habit-target-time"
                type="time"
                required
                value={targetTime}
                onChange={(event) => setTargetTime(event.target.value)}
                className={`mt-2 ${fieldClass} sm:max-w-52`}
              />
              <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                Set the time you aim to complete this habit by. The daily card will ask when it actually happened.
              </p>
            </div>
          )}
          {type === 'tracker' && (
            <div className="mt-3 grid gap-3 rounded-xl bg-[var(--secondary)] p-4 sm:grid-cols-2">
              <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Tracker mode</legend><div className="mt-2 grid grid-cols-2 gap-2">{(['choice', 'number'] as TrackerMode[]).map((mode) => <button key={mode} type="button" aria-pressed={trackerMode === mode} onClick={() => setTrackerMode(mode)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-semibold transition-colors aria-pressed:border-[color:color-mix(in_srgb,var(--primary)_45%,transparent)] aria-pressed:bg-[var(--primary-soft)] aria-pressed:text-[var(--primary-text)]">{mode === 'choice' ? 'Choice' : 'Number'}</button>)}</div></fieldset>
              {trackerMode === 'choice' ? <>
              <div>
                <label htmlFor="tracker-positive-label" className="block text-sm font-medium">Positive label</label>
                <input id="tracker-positive-label" value={trackerPositiveLabel} onChange={(event) => setTrackerPositiveLabel(event.target.value)} maxLength={TRACKER_LABEL_MAX} required className={`mt-2 ${fieldClass}`} />
              </div>
              <div>
                <label htmlFor="tracker-negative-label" className="block text-sm font-medium">Negative label</label>
                <input id="tracker-negative-label" value={trackerNegativeLabel} onChange={(event) => setTrackerNegativeLabel(event.target.value)} maxLength={TRACKER_LABEL_MAX} required className={`mt-2 ${fieldClass}`} />
              </div>
              <p className="text-sm text-[var(--muted-foreground)] sm:col-span-2">Either response counts as logged. The answers remain distinct in history and statistics.</p>
              </> : <><label htmlFor="tracker-unit" className="block text-sm font-medium sm:col-span-2">Unit <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input id="tracker-unit" value={trackerUnit} onChange={(event) => setTrackerUnit(event.target.value)} maxLength={TRACKER_LABEL_MAX} placeholder="e.g., kg, °C, mood" className={`mt-2 ${fieldClass}`} /></label><p className="text-sm text-[var(--muted-foreground)] sm:col-span-2">Record signed decimal values, including zero. Every saved number counts as a logged day.</p></>}
            </div>
          )}
        </fieldset>
      </Section>

      {(type === 'count' || type === 'timed') && (
        <Section title="Target">
          {type === 'count' && (
            <div className="grid gap-4 rounded-xl bg-[var(--secondary)] p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="habit-count-target" className="mb-1 block text-sm font-medium text-[var(--foreground)]">Target</label>
                <input
                  id="habit-count-target"
                  type="text"
                  inputMode="decimal"
                  value={targetDraft}
                  onChange={(e) => { setTargetDraft(e.target.value); const parsed = parseDecimalInput(e.target.value); if (parsed !== null) setTargetValue(parsed); }}
                  onBlur={() => setTargetDraft(String(targetValue))}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="habit-count-unit" className="mb-1 block text-sm font-medium text-[var(--foreground)]">Unit</label>
                <input
                  id="habit-count-unit"
                  type="text"
                  value={targetUnit}
                  onChange={(e) => setTargetUnit(e.target.value)}
                  maxLength={TRACKER_LABEL_MAX}
                  className={fieldClass}
                  placeholder="e.g., glasses"
                />
              </div>
              <label className="block text-sm font-medium text-[var(--foreground)]">Button step
                <input type="number" min="1" max="10000" step="1" value={incrementStep} onChange={(event) => setIncrementStep(Number(event.target.value))} className={`mt-1 ${fieldClass}`} />
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 sm:col-span-2">
                <input type="checkbox" checked={allowOverTarget} onChange={(event) => setAllowOverTarget(event.target.checked)} className="mt-1" />
                <span><span className="block text-sm font-medium">Allow going over target</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Keep counting past the target and show the extra (e.g. 5 / 3). The habit still completes at the target.</span></span>
              </label>
            </div>
          )}

          {type === 'timed' && (
            <div>
              <label htmlFor="habit-timed-target" className="mb-1 block text-sm font-medium text-[var(--foreground)]">Target (minutes)</label>
              <input
                id="habit-timed-target"
                type="number"
                min="1"
                value={Math.max(1, Math.floor(targetValue / 60))}
                onChange={(e) => setTargetValue((parseInt(e.target.value) || 1) * 60)}
                className={fieldClass}
              />
            </div>
          )}
        </Section>
      )}

      <Section title="Schedule">
        <div>
          <label htmlFor="habit-schedule" className="sr-only">Schedule</label>
          <Select
            id="habit-schedule"
            value={scheduleType}
            onChange={(e) => setScheduleType(e.target.value as ScheduleType)}
            className={fieldClass}
          >
            {SCHEDULE_TYPES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </Select>
        </div>

        {scheduleType === 'specific_days' && (
          <div>
            <label className="mb-2 block text-sm font-medium text-[var(--foreground)]">Select days</label>
            <div className="flex flex-wrap gap-2">
              {DAYS_OF_WEEK.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={selectedDays.includes(day.value)}
                  onClick={() => toggleDay(day.value)}
                  className={`min-h-11 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors ${
                    selectedDays.includes(day.value)
                      ? 'border-[color:color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--primary-soft)] text-[var(--primary-text)]'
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
            <label htmlFor="habit-times-per-week" className="mb-1 block text-sm font-medium text-[var(--foreground)]">Times per week</label>
            <input
              id="habit-times-per-week"
              type="number"
              min="1"
              max="7"
              value={timesPerWeek}
              onChange={(e) => setTimesPerWeek(parseInt(e.target.value) || 1)}
              className={fieldClass}
            />
            <label className="mt-3 flex items-start gap-3 rounded-xl border border-[var(--border)] p-3">
              <input type="checkbox" checked={allowOverTarget} onChange={(event) => setAllowOverTarget(event.target.checked)} className="mt-1" />
              <span><span className="block text-sm font-medium">Count sessions beyond the weekly target</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">Keep logging past the quota and show the extra (e.g. 4 / 3 this week). The habit stays on Home after you reach the target.</span></span>
            </label>
          </div>
        )}

        {scheduleType === 'every_x_days' && (
          <div>
            <label htmlFor="habit-every-x-days" className="mb-1 block text-sm font-medium text-[var(--foreground)]">Every X days</label>
            <input
              id="habit-every-x-days"
              type="number"
              min="2"
              value={everyXDays}
              onChange={(e) => setEveryXDays(parseInt(e.target.value) || 2)}
              className={fieldClass}
            />
          </div>
        )}

        {scheduleSupportsCarryOver(scheduleType) && (
          <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3">
            <input type="checkbox" checked={carryOver} onChange={(event) => setCarryOver(event.target.checked)} aria-describedby="habit-carry-over-help" className="mt-1" />
            <span><span className="block text-sm font-medium">Keep showing until done</span><span id="habit-carry-over-help" className="mt-1 block text-sm text-[var(--muted-foreground)]">If you miss a scheduled day, it stays on Home until you tick it or the next scheduled day comes. Ticking it late marks that day as done late.</span></span>
          </label>
        )}
      </Section>

      {dangerZone && (
        <section className="space-y-3 rounded-2xl border border-[color:color-mix(in_srgb,var(--danger)_30%,transparent)] p-4">
          <h2 className="text-base font-semibold text-[var(--danger)]">Danger zone</h2>
          {dangerZone}
        </section>
      )}

      {/* Sticky footer on phone so Create/Save is always reachable; inline on desktop (plan rule 6).
          It sticks just above the fixed BottomNav (h-16 plus the home-indicator inset), not behind it. */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-4 flex gap-3 border-t border-[var(--border)] bg-[color:color-mix(in_srgb,var(--background)_92%,transparent)] px-4 py-3 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} fullWidth>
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
