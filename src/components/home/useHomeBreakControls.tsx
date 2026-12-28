'use client';

import { useRef, useState } from 'react';
import { createBreak, updateBreak, markBreakDay, unmarkBreakDay, restoreBreakDay } from '@/actions/breaks';
import { Button, Modal, ModalFooter } from '@/components/ui';
import { BreakFields, type BreakDraft } from '@/components/settings/BreakFields';
import { PlannerUndoToast, type PlannerToastState } from '@/components/planner/PlannerUndoToast';
import type { BreakRecord } from '@/lib/breaks';

export function useHomeBreakControls({ day, onBreak, covering, onChanged }: {
  day: string; onBreak: boolean; covering?: BreakRecord;
  onChanged: (before: readonly BreakRecord[], after: readonly BreakRecord[]) => void;
}) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [errorDay, setErrorDay] = useState(day);
  if (errorDay !== day) { setErrorDay(day); setError(''); }
  const [toast, setToast] = useState<PlannerToastState | null>(null);
  const [draft, setDraft] = useState<BreakDraft | null>(null);
  const [editing, setEditing] = useState<BreakRecord>();
  const startDateRef = useRef<HTMLInputElement>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true; setPending(true); setError('');
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : 'The break could not be saved.'); }
    finally { busy.current = false; setPending(false); }
  };
  const toggle = () => run(async () => {
    const result = await (onBreak ? unmarkBreakDay(day) : markBreakDay(day));
    if (result.error || !result.data) { setError(result.error?.message ?? 'The break could not be saved.'); return; }
    const { snapshot, summary } = result.data;
    onChanged(snapshot.before, snapshot.after);
    setToast({ id: Date.now(), message: summary, action: { label: 'Undo', run: () => { void run(async () => {
      setToast((value) => value && { ...value, busy: true });
      try {
        const restored = await restoreBreakDay(snapshot);
        if (restored.error) { setToast({ id: Date.now(), message: restored.error.message, tone: 'error' }); return; }
        onChanged(snapshot.after, snapshot.before);
        setToast({ id: Date.now(), message: 'Break change undone.' });
      } catch (e) { setToast({ id: Date.now(), message: e instanceof Error ? e.message : 'Undo failed.', tone: 'error' }); }
    }); } } });
  });
  const controls = <div className="mt-3 px-1">
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" disabled={pending} onClick={() => { void toggle(); }}>{onBreak ? 'Remove break' : 'Take a break'}</Button>
      <button type="button" disabled={pending} className="min-h-11 min-w-11 text-sm text-[var(--muted-foreground)] underline-offset-4 hover:underline" onClick={() => {
        setError(''); setEditing(covering);
        setDraft({ startDate: covering?.start_date ?? day, endDate: covering?.end_date ?? day, label: covering?.label ?? '' });
      }}>{onBreak ? 'Edit dates' : 'Pick dates'}</button>
    </div>
    {error && !draft && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
  </div>;
  const dialog = <>
    <Modal isOpen={draft !== null} onClose={() => { if (!busy.current) { setDraft(null); setError(''); } }} title={editing ? 'Edit break' : 'Add a break'} initialFocusRef={startDateRef}>
      {draft && <form onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = editing ? await updateBreak(editing.id, draft) : await createBreak(draft);
        if (result.error || !result.data) { setError(result.error?.message ?? 'The break could not be saved.'); return; }
        onChanged(editing ? [editing] : [], [result.data]); setDraft(null);
      }); }}>
        <div className="space-y-4"><BreakFields draft={draft} setDraft={setDraft} startDateRef={startDateRef} />
          {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        </div>
        <ModalFooter><Button type="button" variant="secondary" disabled={pending} onClick={() => { setDraft(null); setError(''); }}>Cancel</Button><Button type="submit" disabled={pending} isLoading={pending}>Save break</Button></ModalFooter>
      </form>}
    </Modal>
    <PlannerUndoToast toast={toast} onDismiss={() => setToast(null)} />
  </>;
  return { controls, dialog };
}
