'use client';

import { useId, useState } from 'react';
import { updatePlannerAutoResolve } from '@/actions/preferences';

interface PlannerAutoResolveSettingProps {
  initialEnabled: boolean;
  /** The saved preference could not be read; the default is a placeholder, so the switch stays off-limits. */
  loadError?: boolean;
}

export function PlannerAutoResolveSetting({ initialEnabled, loadError = false }: PlannerAutoResolveSettingProps) {
  const id = useId();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = async () => {
    if (loadError || saving) return;
    const next = !enabled;
    setEnabled(next);
    setError('');
    setSaving(true);
    const result = await updatePlannerAutoResolve(next);
    if (result.error) {
      setEnabled(!next);
      setError(result.error.message);
    }
    setSaving(false);
  };

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={`${id}-title`} className="font-semibold text-[var(--card-foreground)]">Automatically move tasks and habits out of the way of events</h2>
          <p id={`${id}-desc`} className="mt-2 max-w-xl text-sm leading-6 text-[var(--muted-foreground)]">
            {enabled
              ? 'On. Moves are announced on the planner and can be undone.'
              : 'Moves only that day’s block to the next free slot in your working hours. Events never move. You can undo each move.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-desc`}
          disabled={loadError || saving}
          onClick={toggle}
          className="group -my-1 -mr-1 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className={`relative block h-6 w-11 rounded-full border transition-colors ${enabled ? 'border-[var(--primary)] bg-[var(--primary)]' : 'border-[var(--border)] bg-[var(--muted)]'}`}>
            <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[var(--background)] shadow transition-transform motion-reduce:transition-none ${enabled ? 'translate-x-5' : ''}`} />
          </span>
        </button>
      </div>
      {loadError ? (
        <p role="alert" className="mt-3 text-sm text-[var(--danger)]">Couldn’t load this setting. Reload the page to change it.</p>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null}
    </section>
  );
}
