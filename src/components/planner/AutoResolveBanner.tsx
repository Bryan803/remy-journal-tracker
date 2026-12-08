'use client';

import type { ReactNode } from 'react';
import { isAutoNoticeEmpty, type PlannerAutoMove, type PlannerAutoNotice, type PlannerAutoStuck } from '@/lib/planner/auto-resolve-notice';
import { plannerDayPhrase } from './ConflictPanel';

export type PlannerAutoNoticePart = 'moves' | 'stuck' | 'error';

interface AutoResolveBannerProps {
  notice: PlannerAutoNotice;
  todayKey: string;
  /** occurrenceKeys whose Undo is running. */
  undoing: ReadonlySet<string>;
  /** A retried pass is running. */
  retrying: boolean;
  onUndo: (move: PlannerAutoMove) => void;
  onUndoAll: () => void;
  onFix: (stuck: PlannerAutoStuck) => void;
  onRetry: () => void;
  onDismiss: (part: PlannerAutoNoticePart) => void;
}

const actionClass = 'min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-disabled:cursor-wait aria-disabled:opacity-60';

/** Bold titles joined as "A", "A and B", "A, B and C". */
function Titles({ titles }: { titles: readonly string[] }) {
  return <>{titles.map((title, index) => <span key={`${title}:${index}`}>
    {index > 0 && (index === titles.length - 1 ? ' and ' : ', ')}
    <strong className="font-semibold">{title}</strong>
  </span>)}</>;
}

function Card({ tone, label, onDismiss, children }: { tone: 'ok' | 'bad'; label: string; onDismiss: () => void; children: ReactNode }) {
  const toneClass = tone === 'bad' ? 'border-[var(--danger)] bg-[var(--danger-soft)]' : 'border-[var(--primary)] bg-[var(--primary-soft)]';
  return <section aria-label={label} className={`flex items-start gap-1 rounded-2xl border py-1 pl-3 pr-1 text-[var(--foreground)] ${toneClass}`}>
    <div className="min-w-0 flex-1">{children}</div>
    <button type="button" aria-label={`Dismiss: ${label}`} onClick={onDismiss} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--muted-foreground)] hover:bg-[color:color-mix(in_srgb,var(--foreground)_8%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M6 18 18 6M6 6l12 12" strokeWidth="2" strokeLinecap="round" /></svg>
    </button>
  </section>;
}

function Line({ children, action }: { children: ReactNode; action: ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-2">
    <p className="min-w-0 flex-1 py-2 text-sm">{children}</p>
    {action}
  </li>;
}

/**
 * The notice at the top of the Planner after auto-resolve ran: what moved (Undo per item, Undo all), what it couldn't move
 * (Fix opens that block's editor), and a failed pass (Retry). The live region stays mounted so each new notice is read out.
 */
export function AutoResolveBanner({ notice, todayKey, undoing, retrying, onUndo, onUndoAll, onFix, onRetry, onDismiss }: AutoResolveBannerProps) {
  const { moves, stuck, error } = notice;
  const allUndoing = moves.length > 1 && moves.every((move) => undoing.has(move.occurrenceKey));
  return <div aria-live="polite" className={`flex flex-col gap-2 ${isAutoNoticeEmpty(notice) ? '' : 'mb-3'}`}>
    {moves.length > 0 && <Card tone="ok" label="Automatic moves" onDismiss={() => onDismiss('moves')}>
      <ul>
        {moves.map((move) => {
          const busy = undoing.has(move.occurrenceKey);
          const day = move.to.dateKey === todayKey ? '' : ` ${plannerDayPhrase(move.to.dateKey, todayKey)}`;
          return <Line key={move.occurrenceKey} action={<button type="button" aria-label={`Undo moving ${move.title}`} aria-disabled={busy || undefined} onClick={busy ? undefined : () => onUndo(move)} className={`${actionClass} text-[var(--primary-text)]`}>{busy ? 'Undoing…' : 'Undo'}</button>}>
            Moved <strong className="font-semibold">{move.title}</strong> to {move.to.startTime}{day}{move.because.length > 0 && <> because of <Titles titles={move.because} /></>}
          </Line>;
        })}
      </ul>
      {moves.length > 1 && <div className="flex justify-end border-t border-[color:color-mix(in_srgb,var(--primary)_35%,transparent)]">
        <button type="button" aria-disabled={allUndoing || undefined} onClick={allUndoing ? undefined : onUndoAll} className={`${actionClass} text-[var(--primary-text)]`}>{allUndoing ? 'Undoing…' : 'Undo all'}</button>
      </div>}
    </Card>}
    {stuck.length > 0 && <Card tone="bad" label="Couldn’t move automatically" onDismiss={() => onDismiss('stuck')}>
      <ul>
        {stuck.map((item) => {
          const free = item.durationMinutes ? `no free ${item.durationMinutes} min` : 'no free time';
          return <Line key={item.occurrenceKey} action={<button type="button" aria-label={`Fix ${item.title}`} onClick={() => onFix(item)} className={`${actionClass} text-[var(--danger)]`}>Fix</button>}>
            Couldn’t move <strong className="font-semibold">{item.title}</strong> automatically: {free} {plannerDayPhrase(item.at.dateKey, todayKey)}. Left at {item.at.startTime}.
          </Line>;
        })}
      </ul>
    </Card>}
    {error && <Card tone="bad" label="Automatic move failed" onDismiss={() => onDismiss('error')}>
      <ul>
        <Line action={<button type="button" aria-disabled={retrying || undefined} onClick={retrying ? undefined : onRetry} className={`${actionClass} text-[var(--danger)]`}>{retrying ? 'Retrying…' : 'Retry'}</button>}>
          Couldn’t move <strong className="font-semibold">{error.label}</strong>. Nothing {error.partial ? 'else ' : ''}changed.
        </Line>
      </ul>
    </Card>}
  </div>;
}
