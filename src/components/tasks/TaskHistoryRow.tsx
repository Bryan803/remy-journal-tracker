import type { ReactNode } from 'react';
import type { HistoryItem } from '@/actions/task-history';
import { TrashIcon } from '@/components/notes/icons';
import { StatusMark } from '@/components/ui/StatusMark';
import { strokeIcon } from '@/components/ui/strokeIcon';
import { dateKeyFromDate, formatCalendarDateKey } from '@/lib/calendar-date';

const ArrowRightIcon = strokeIcon('M5 12h14m-6-6 6 6-6 6');

export function TaskHistoryRow({ item, timeZone, children }: {
  item: HistoryItem;
  timeZone: string;
  children?: ReactNode;
}) {
  const currentYear = dateKeyFromDate(new Date(), timeZone).slice(0, 4);
  const dateLabel = (date: string) => formatCalendarDateKey(date, {
    day: 'numeric', month: 'short', ...(date.slice(0, 4) !== currentYear ? { year: 'numeric' } : {}),
  });
  const status = item.action === 'completed' ? 'Completed'
    : item.action === 'deleted' ? 'Deleted'
      : item.moved_to_date ? `Moved to ${dateLabel(item.moved_to_date)}` : 'Moved';
  const metadata = [
    item.source === 'backlog' ? 'Task list' : 'Day task',
    item.original_date ? `Assigned ${dateLabel(item.original_date)}` : null,
    new Intl.DateTimeFormat('en-GB', { timeZone, timeStyle: 'short' }).format(new Date(item.created_at)),
  ].filter(Boolean).join(' · ');

  return (
    <li aria-label={`${status}: ${item.name}`} className="@container/row grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-2xl bg-[var(--secondary)] p-4">
      <span aria-hidden="true" className={`flex w-7 justify-center pt-0.5 ${item.action === 'completed' ? 'text-[color:color-mix(in_srgb,var(--success)_75%,var(--foreground))]' : 'text-[var(--muted-foreground)]'}`}>
        {item.action === 'completed' ? <StatusMark done />
          : item.action === 'deleted' ? <TrashIcon className="h-6 w-6" /> : <ArrowRightIcon className="h-6 w-6" />}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.name}</h3>
          <span className={`text-sm font-medium ${item.action === 'completed' ? 'text-[color:color-mix(in_srgb,var(--success)_75%,var(--foreground))]' : 'text-[var(--muted-foreground)]'}`}>{status}</span>
        </div>
        <p className="mt-1 text-sm text-[var(--muted-foreground)] [overflow-wrap:anywhere]">{metadata}</p>
      </div>
      {children && <div className="col-span-full @min-[12rem]/row:col-start-2 @min-[12rem]/row:col-end-3 flex min-w-0 flex-wrap gap-2">{children}</div>}
    </li>
  );
}
