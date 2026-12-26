import { expect, it } from 'vitest';
import { matchExistingIds } from '@/lib/backup/match';
import type { Backup } from '@/lib/backup/schema';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const date = '2026-09-30';
const backupOf = (sections: Backup['sections']): Backup => ({ version: 1, app: 're;my', exported_at: '2026-09-30T00:00:00Z', sections });

it('gives rows the id of the existing row with the same unique key, and every reference follows', () => {
  const file = backupOf({
    settings: { profiles: [{ id: uuid(1) }] },
    categories: { categories: [{ id: uuid(2), name: 'Health' }] },
    habits: { habits: [{ id: uuid(3), category_id: uuid(2) }] },
    habit_completions: { habit_completions: [{ id: uuid(4), habit_id: uuid(3), completed_date: date }] },
    journal: { journal_entries: [{ id: uuid(5), entry_date: date }], journal_attachments: [{ id: uuid(6), entry_id: uuid(5) }] },
    planner: {
      planner_calendars: [{ id: uuid(7), name: 'PERSONAL' }],
      planner_events: [{ id: uuid(8), calendar_id: uuid(7) }],
      planner_log_templates: [{ id: uuid(9), name: 'Daily log' }],
      planner_log_weekday_defaults: [{ id: uuid(10), weekday: 1, template_id: uuid(9) }],
      planner_day_logs: [{ id: uuid(11), log_date: date, template_id: uuid(9) }],
    },
  });
  const current = backupOf({
    settings: { profiles: [{ id: uuid(21) }] },
    categories: { categories: [{ id: uuid(22), name: 'Health' }] },
    habit_completions: { habit_completions: [{ id: uuid(24), habit_id: uuid(3), completed_date: date }] },
    journal: { journal_entries: [{ id: uuid(25), entry_date: date }] },
    planner: {
      planner_calendars: [{ id: uuid(27), name: 'Personal' }],
      planner_log_templates: [{ id: uuid(29), name: 'daily LOG' }],
      planner_log_weekday_defaults: [{ id: uuid(30), weekday: 1, template_id: uuid(29) }],
      planner_day_logs: [{ id: uuid(31), log_date: date }],
    },
  });
  const { sections } = matchExistingIds(file, current, []);
  expect(sections.settings!.profiles[0].id).toBe(uuid(21));
  expect(sections.categories!.categories[0].id).toBe(uuid(22));
  expect(sections.habits!.habits[0]).toEqual({ id: uuid(3), category_id: uuid(22) });
  expect(sections.habit_completions!.habit_completions[0].id).toBe(uuid(24));
  expect(sections.journal!.journal_entries[0].id).toBe(uuid(25));
  expect(sections.journal!.journal_attachments[0].entry_id).toBe(uuid(25));
  expect(sections.planner).toEqual({
    planner_calendars: [{ id: uuid(27), name: 'PERSONAL' }],
    planner_events: [{ id: uuid(8), calendar_id: uuid(27) }],
    planner_log_templates: [{ id: uuid(29), name: 'Daily log' }],
    planner_log_weekday_defaults: [{ id: uuid(30), weekday: 1, template_id: uuid(29) }],
    planner_day_logs: [{ id: uuid(31), log_date: date, template_id: uuid(29) }],
  });
  expect(file.sections.categories!.categories[0].id).toBe(uuid(2));
});

it('never gives two incoming rows the same id', () => {
  const file = backupOf({
    categories: { categories: [
      { id: uuid(1), name: 'Work' }, // the account has "Work" under the id of the next row
      { id: uuid(2), name: 'Renamed' },
      { id: uuid(3), name: 'Life' }, { id: uuid(4), name: 'Life' },
    ] },
    habits: { habits: [{ id: uuid(5), category_id: uuid(1) }, { id: uuid(6), category_id: uuid(4) }] },
  });
  const current = backupOf({ categories: { categories: [{ id: uuid(2), name: 'Work' }, { id: uuid(9), name: 'Life' }] } });
  const { sections } = matchExistingIds(file, current, []);
  expect(sections.categories!.categories.map((row) => row.id)).toEqual([uuid(2), uuid(9)]);
  expect(sections.habits!.habits.map((row) => row.category_id)).toEqual([uuid(2), uuid(9)]);
});

it('joins an old day task to the one its list task has now only when day tasks are replaced', () => {
  const file = backupOf({ day_tasks: {
    day_tasks: [{ id: uuid(1), source_task_id: uuid(9) }],
    day_task_states: [{ id: uuid(2), task_id: uuid(1), state_date: date }],
  } });
  const current = backupOf({ day_tasks: { day_tasks: [{ id: uuid(3), source_task_id: uuid(9) }] } });
  expect(matchExistingIds(file, current, [])).toEqual(file);
  expect(matchExistingIds(file, current, ['day_tasks']).sections.day_tasks).toEqual({
    day_tasks: [{ id: uuid(3), source_task_id: uuid(9) }],
    day_task_states: [{ id: uuid(2), task_id: uuid(3), state_date: date }],
  });
});

it('stops a Replace that needs a name another row has taken; Merge skips such a row anyway', () => {
  const file = backupOf({ categories: { categories: [{ id: uuid(1), name: 'Work' }] } });
  const current = backupOf({ categories: { categories: [{ id: uuid(1), name: 'Office' }, { id: uuid(2), name: 'Work' }] } });
  expect(() => matchExistingIds(file, current, ['categories'])).toThrow('“Work” now belongs to another row');
  expect(matchExistingIds(file, current, [])).toEqual(file);
  // The row that has the name now can be in the file as well.
  const swapped = (first: string, second: string) => backupOf({ categories: { categories: [{ id: uuid(1), name: first }, { id: uuid(2), name: second }] } });
  expect(() => matchExistingIds(swapped('Work', 'Life'), swapped('Life', 'Work'), ['categories'])).toThrow('“Work” now belongs to another row');
  expect(matchExistingIds(swapped('Work', 'Life'), swapped('Life', 'Work'), [])).toEqual(swapped('Work', 'Life'));
  const deleted = backupOf({ categories: { categories: [{ id: uuid(2), name: 'Work' }] } });
  expect(() => matchExistingIds(swapped('Work', 'Life'), deleted, ['categories'])).toThrow('“Work” now belongs to another row');
});
