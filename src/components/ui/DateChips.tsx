'use client';

import { addCalendarDays } from '@/lib/calendar-date';

/**
 * Yesterday / Today / Tomorrow quick-pick chips shown next to a date input, so choosing a nearby
 * (often past) date takes one tap instead of opening the native date picker.
 */
export function DateChips({ todayKey, value, onSelect }: { todayKey: string; value: string; onSelect: (dateKey: string) => void }) {
  const options: Array<{ label: string; dateKey: string }> = [
    { label: 'Yesterday', dateKey: addCalendarDays(todayKey, -1) },
    { label: 'Today', dateKey: todayKey },
    { label: 'Tomorrow', dateKey: addCalendarDays(todayKey, 1) },
  ];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick date">
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={value === option.dateKey}
          onClick={() => onSelect(option.dateKey)}
          className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${value === option.dateKey ? 'border-[color:color-mix(in_srgb,var(--primary)_40%,transparent)] bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--secondary)]'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
