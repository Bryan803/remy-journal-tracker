import type { PlannerBlockInput } from '@/actions/planner';
import type { PlannerBlock } from '@/types/planner';

/** Which action the planner block editor should call for the current form. Pure so the routing is testable. */
export type BlockEditScope = 'occurrence' | 'series';

export interface BlockEditorForm {
  date: string;
  time: string;
  duration: number;
  reminders: number[];
  weekdays: number[];
}

export type BlockSavePlan =
  | { action: 'create'; input: PlannerBlockInput }
  | { action: 'update'; id: string; input: PlannerBlockInput }
  | { action: 'exception'; id: string; originalDate: string; input: { movedDate: string | null; startTime: string; durationMinutes: number } };

export function planBlockSave(
  source: { type: 'task' | 'habit'; id: string },
  form: BlockEditorForm,
  existing?: { block: PlannerBlock; originalDate: string; scope: BlockEditScope },
): BlockSavePlan {
  const input = (startDate: string): PlannerBlockInput => ({
    sourceType: source.type, sourceId: source.id, startDate, startTime: form.time,
    durationMinutes: form.duration, reminderOffsets: form.reminders, quotaWeekdays: form.weekdays,
  });
  if (!existing) return { action: 'create', input: input(form.date) };
  // Task sessions are single blocks: always edit the block itself, including its date.
  if (source.type === 'task') return { action: 'update', id: existing.block.id, input: input(form.date) };
  if (existing.scope === 'series') {
    // A habit block repeats from its own start date; editing "all future times" must not move that anchor.
    return { action: 'update', id: existing.block.id, input: input(existing.block.start_date) };
  }
  return {
    action: 'exception', id: existing.block.id, originalDate: existing.originalDate,
    input: { movedDate: form.date === existing.originalDate ? null : form.date, startTime: form.time, durationMinutes: form.duration },
  };
}
