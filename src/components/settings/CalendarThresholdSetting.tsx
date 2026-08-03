'use client';

import { useState } from 'react';
import { updateCalendarFailureThreshold } from '@/actions/preferences';
import { Button } from '@/components/ui';

interface CalendarThresholdSettingProps {
  initialThreshold: number;
}

export function CalendarThresholdSetting({
  initialThreshold,
}: CalendarThresholdSettingProps) {
  const [threshold, setThreshold] = useState(initialThreshold);
  const [savedThreshold, setSavedThreshold] = useState(initialThreshold);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const save = async () => {
    setSaving(true);
    setMessage('');
    const result = await updateCalendarFailureThreshold(threshold);
    if (result.error) {
      setMessage(result.error.message);
    } else {
      setSavedThreshold(threshold);
      setMessage('Calendar threshold saved.');
    }
    setSaving(false);
  };

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-xl">
          <p className="text-sm font-medium text-[var(--accent)]">Calendar</p>
          <div className="mt-1 flex items-baseline gap-3">
            <h2 className="font-semibold text-[var(--card-foreground)]">
              Failure threshold
            </h2>
            <output
              htmlFor="calendar-failure-threshold"
              className="rounded-full bg-[#f1d89e] px-2.5 py-1 text-sm font-semibold tabular-nums text-[#705722] dark:bg-[#806d42] dark:text-[#fff8e7]"
            >
              {threshold}%
            </output>
          </div>
          <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
            Past days below {threshold}% appear red.{' '}
            {threshold === 100
              ? 'Only completed days appear green.'
              : `Days from ${threshold}% to 99% appear amber, and completed days stay green.`}
          </p>
          <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
            Today remains amber while it is still in progress, even below this
            threshold.
          </p>
        </div>
        <Button
          type="button"
          onClick={save}
          isLoading={saving}
          disabled={saving || threshold === savedThreshold}
          className="shrink-0"
        >
          Save threshold
        </Button>
      </div>

      <div className="mt-5">
        <label
          htmlFor="calendar-failure-threshold"
          className="sr-only"
        >
          Calendar failure threshold percentage
        </label>
        <input
          id="calendar-failure-threshold"
          type="range"
          min="1"
          max="100"
          step="1"
          value={threshold}
          onChange={(event) => {
            setThreshold(Number(event.target.value));
            setMessage('');
          }}
          className="h-11 w-full cursor-pointer accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
          aria-valuetext={`${threshold} percent`}
        />
        <div
          aria-hidden="true"
          className="flex justify-between text-xs tabular-nums text-[var(--muted-foreground)]"
        >
          <span>1%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </div>

      {message && (
        <p
          role="status"
          className="mt-4 text-sm text-[var(--muted-foreground)]"
        >
          {message}
        </p>
      )}
    </section>
  );
}
