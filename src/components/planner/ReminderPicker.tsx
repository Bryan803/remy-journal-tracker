'use client';

import { useRef, useState } from 'react';
import { Select } from '@/components/ui/Select';
import { addReminder, allDayReminderOffset, customReminderOffset, reminderLabel, REMINDER_CHOICES } from '@/lib/planner/reminder-choices';

const chip = 'min-h-11 min-w-11 rounded-lg border border-[var(--border)] px-3 text-xs focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

export function ReminderPicker({ values, onChange, isAllDay = false, disabled = false, label = 'Remind me' }: {
  values: number[]; onChange: (values: number[]) => void; isAllDay?: boolean; disabled?: boolean; label?: string;
}) {
  const [custom, setCustom] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<'minutes' | 'hours'>('minutes');
  const [after, setAfter] = useState(false);
  const [times, setTimes] = useState(['09:00', '20:00']);
  const [error, setError] = useState('');
  const anchor = useRef<HTMLFieldSetElement>(null);
  const add = (getOffset: () => number) => {
    try { onChange(addReminder(values, getOffset())); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Choose a valid reminder.'); }
  };
  const remove = (value: number) => {
    const buttons = Array.from(anchor.current?.querySelectorAll<HTMLButtonElement>('button[data-remove]') ?? []);
    const index = buttons.findIndex((button) => Number(button.dataset.remove) === value);
    (buttons[index + 1] ?? buttons[index - 1])?.focus();
    if (buttons.length === 1) anchor.current?.querySelector<HTMLButtonElement>('button')?.focus();
    onChange(values.filter((item) => item !== value)); setError('');
  };
  const extras = isAllDay ? values : values.filter((value) => !REMINDER_CHOICES.some((choice) => choice.value === value));
  return <fieldset ref={anchor} disabled={disabled} className="space-y-2 disabled:opacity-60">
    <legend className="text-sm font-semibold">{label}</legend>
    {isAllDay ? ['On the day', 'The day before'].map((heading, index) => <div key={heading} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 basis-48 grow text-xs font-semibold">{heading}<input type="time" className="planner-input mt-1 min-h-11" value={times[index]} onChange={(e) => setTimes(times.map((time, i) => i === index ? e.target.value : time))} /></label>
      <button type="button" className={chip} aria-label={`Add ${heading.toLowerCase()} reminder`} onClick={() => add(() => allDayReminderOffset(times[index], index === 1))}>Add</button>
    </div>) : <>
      {(['before', 'after'] as const).map((group) => <div key={group} role="group" aria-label={group === 'before' ? 'Before' : 'After start'}>
        <p className="text-xs font-semibold text-[var(--muted-foreground)]">{group === 'before' ? 'Before' : 'After start'}</p>
        <div className="mt-1 flex flex-wrap gap-2">{REMINDER_CHOICES.filter((choice) => choice.group === group).map(({ value, label: text }) => <label key={value} className={`${chip} flex cursor-pointer items-center gap-2 has-[:checked]:bg-[var(--primary-soft)] has-[:checked]:text-[var(--primary-text)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)]`}>
          <input type="checkbox" className="sr-only" checked={values.includes(value)} disabled={values.length >= 8 && !values.includes(value)} onChange={() => values.includes(value) ? onChange(values.filter((item) => item !== value)) : add(() => value)} />{values.includes(value) && <span aria-hidden="true">✓</span>}{text}
        </label>)}</div>
      </div>)}
      <button type="button" className={chip} aria-expanded={custom} onClick={() => setCustom(!custom)}>Custom</button>
      {custom && <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Number<input autoFocus type="number" step="1" min="1" className="planner-input min-h-11 w-24" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="text-xs">Unit<Select className="planner-input min-h-11" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}><option value="minutes">minutes</option><option value="hours">hours</option></Select></label>
        <label className="text-xs">When<Select className="planner-input min-h-11" value={after ? 'after' : 'before'} onChange={(e) => setAfter(e.target.value === 'after')}><option value="before">before</option><option value="after">after</option></Select></label>
        <button type="button" className={chip} onClick={() => add(() => customReminderOffset(amount, unit, after))}>Add</button>
      </div>}
    </>}
    {extras.length > 0 && <div className="flex flex-wrap gap-2">{extras.map((value) => <button key={value} data-remove={value} type="button" className={`${chip} bg-[var(--primary-soft)] text-[var(--primary-text)]`} aria-label={`Remove ${reminderLabel(value, isAllDay)}`} onClick={() => remove(value)}>{reminderLabel(value, isAllDay)} ×</button>)}</div>}
    {values.length >= 8 && <p className="text-xs text-[var(--muted-foreground)]">Up to 8 reminders.</p>}
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
  </fieldset>;
}
