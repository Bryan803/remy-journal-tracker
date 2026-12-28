'use client';

import type { Ref } from 'react';
import { MAX_BREAK_LABEL } from '@/lib/breaks';

const fieldClass = 'mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3';
export interface BreakDraft { startDate: string; endDate: string; label: string }
export function BreakFields({ draft, setDraft, startDateRef }: { draft: BreakDraft; setDraft: (draft: BreakDraft) => void; startDateRef?: Ref<HTMLInputElement> }) {
  return <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Start date<input ref={startDateRef} type="date" required value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} className={fieldClass} /></label>
              <label className="text-sm font-medium">End date<input type="date" required value={draft.endDate} min={draft.startDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} className={fieldClass} /></label>
            </div>
            <label className="block text-sm font-medium">Label <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input maxLength={MAX_BREAK_LABEL} placeholder="Trip with friends" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} className={fieldClass} /></label>
  </>;
}
