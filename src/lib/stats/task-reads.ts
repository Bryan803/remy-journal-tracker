import type { createClient } from '@/lib/supabase/server';
import { selectAllPages } from '@/lib/supabase/paging';
import type { DayTask, DayTaskAssignmentEvent, DayTaskState, Task } from '@/types/database';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

/** Day tasks, their assignment events and their states through endDateKey, paged past the API row limit with unique order keys. */
export async function loadStatisticsTaskRows(supabase: ServerSupabaseClient, userId: string, endDateKey: string) {
  const [dayTasks, taskStates, assignmentEvents] = await Promise.all([
    selectAllPages<DayTask>((from, to) => supabase.from('day_tasks').select('*').eq('user_id', userId)
      .order('task_date').order('created_at').order('id').range(from, to)),
    selectAllPages<DayTaskState>((from, to) => supabase.from('day_task_states').select('*').eq('user_id', userId)
      .lte('state_date', endDateKey).order('state_date').order('id').range(from, to)),
    selectAllPages<DayTaskAssignmentEvent>((from, to) => supabase.from('day_task_assignment_events').select('*').eq('user_id', userId)
      .order('effective_at').order('id').range(from, to)),
  ]);
  return { dayTasks, taskStates, assignmentEvents };
}

/** List tasks completed between two instants, paged past the API row limit with unique order keys. */
export function loadStatisticsListTasks(supabase: ServerSupabaseClient, userId: string, fromInstant: string, toInstant: string) {
  return selectAllPages<Pick<Task, 'id' | 'completed_at'>>((from, to) => supabase.from('tasks').select('id, completed_at').eq('user_id', userId)
    .gte('completed_at', fromInstant).lte('completed_at', toInstant).order('completed_at').order('id').range(from, to));
}
