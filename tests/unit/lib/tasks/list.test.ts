import { describe, expect, it } from 'vitest';
import { getListTaskStatus, parseQuickAddLines, splitListTasks, takeQuickAddLines, type ListTask } from '@/lib/tasks/list';
import type { DayTask } from '@/types/database';

const TZ = 'Asia/Jakarta';
const TODAY = '2026-11-16';

const dayTask = (o: Partial<DayTask> = {}): DayTask => ({ id: 'dt', user_id: 'u', name: 'x', task_date: TODAY, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: 't', created_at: '', updated_at: '', ...o });
const task = (o: Partial<ListTask> = {}): ListTask => ({ id: 't', user_id: 'u', name: 'T', effort: null, due_date: null, tags: [], priority: 'normal', rank: 1, is_manually_ranked: false, note: null, completed_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '', items: [], dayTask: null, ...o });

describe('getListTaskStatus', () => {
  it('plain open', () => {
    expect(getListTaskStatus(task(), TODAY, TZ)).toMatchObject({ kind: 'plain', done: false, completedOn: null, scheduledDate: null, carriedOver: false, progressLabel: null });
  });
  it('plain done uses completed_at in the profile time zone', () => {
    const s = getListTaskStatus(task({ completed_at: '2026-11-16T18:30:00Z' }), TODAY, TZ);
    expect(s.done).toBe(true);
    expect(s.completedOn).toBe('2026-11-17');
  });
  it('counts sub-items', () => {
    const item = (is_done: boolean) => ({ id: String(Math.random()), user_id: 'u', task_id: 't', name: 'i', is_done, position: 0, created_at: '', updated_at: '' });
    const s = getListTaskStatus(task({ items: [item(true), item(false), item(true)] }), TODAY, TZ);
    expect([s.itemsDone, s.itemsTotal]).toEqual([2, 3]);
  });
  it('linked yes/no done via state, even with stale tasks.completed_at null', () => {
    const s = getListTaskStatus(task({ dayTask: dayTask({ completed_at: '2026-11-16T03:00:00Z', state_date: TODAY }) }), TODAY, TZ);
    expect(s).toMatchObject({ kind: 'scheduled_yes_no', done: true, completedOn: TODAY, scheduledDate: TODAY, progressLabel: null });
  });
  it('ignores own completed_at when linked', () => {
    const s = getListTaskStatus(task({ completed_at: '2026-11-10T00:00:00Z', dayTask: dayTask() }), TODAY, TZ);
    expect(s.done).toBe(false);
  });
  it('linked track not done shows progress', () => {
    const s = getListTaskStatus(task({ dayTask: dayTask({ type: 'track', target_value: 10, target_unit: 'pages', current_value: 3 }) }), TODAY, TZ);
    expect(s).toMatchObject({ kind: 'scheduled_typed', done: false, progressLabel: '3 / 10 pages' });
  });
  it('linked time done shows the time', () => {
    const s = getListTaskStatus(task({ dayTask: dayTask({ type: 'time', completed_time: '09:30:00', state_date: TODAY }) }), TODAY, TZ);
    expect(s).toMatchObject({ kind: 'scheduled_typed', done: true, progressLabel: '09:30' });
  });
  it('linked time not done says Not yet', () => {
    expect(getListTaskStatus(task({ dayTask: dayTask({ type: 'time' }) }), TODAY, TZ).progressLabel).toBe('Not yet');
  });
  it('carriedOver only when past and open', () => {
    expect(getListTaskStatus(task({ dayTask: dayTask({ task_date: '2026-11-15' }) }), TODAY, TZ).carriedOver).toBe(true);
    expect(getListTaskStatus(task({ dayTask: dayTask({ task_date: TODAY }) }), TODAY, TZ).carriedOver).toBe(false);
    expect(getListTaskStatus(task({ dayTask: dayTask({ task_date: '2026-11-15', completed_at: '2026-11-15T03:00:00Z', state_date: '2026-11-15' }) }), TODAY, TZ).carriedOver).toBe(false);
  });
  it('completion after today is not done', () => {
    const s = getListTaskStatus(task({ dayTask: dayTask({ completed_at: '2026-11-20T03:00:00Z', state_date: '2026-11-20' }) }), TODAY, TZ);
    expect(s.done).toBe(false);
  });
});

describe('splitListTasks', () => {
  it('orders open by rank and done newest first, capped at 50', () => {
    const done = Array.from({ length: 55 }, (_, i) => task({ id: `d${i}`, completed_at: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() }));
    const { open, done: d } = splitListTasks([task({ id: 'b', rank: 2 }), task({ id: 'a', rank: 1 }), ...done], TODAY, TZ);
    expect(open.map((t) => t.id)).toEqual(['a', 'b']);
    expect(d).toHaveLength(50);
    expect(d[0].id).toBe('d54');
  });
  it('linked task done by day task goes to done even without completed_at', () => {
    const linked = task({ id: 'l', dayTask: dayTask({ completed_at: '2026-11-16T03:00:00Z', state_date: TODAY }) });
    const { open, done } = splitListTasks([linked], TODAY, TZ);
    expect(open).toHaveLength(0);
    expect(done.map((t) => t.id)).toEqual(['l']);
  });
  it('matches the server open-set: completed_at set means not open (DB clears it on un-tick)', () => {
    const { open } = splitListTasks([task({ completed_at: '2026-11-10T00:00:00Z', dayTask: dayTask() })], TODAY, TZ);
    expect(open).toHaveLength(0);
  });
});

describe('parseQuickAddLines', () => {
  it('strips bullets, blanks and whitespace', () => {
    expect(parseQuickAddLines('- [ ] a\n\n2. b\n  c  ')).toEqual(['a', 'b', 'c']);
    expect(parseQuickAddLines('* x')).toEqual(['x']);
  });
  it('caps length and count', () => {
    expect(parseQuickAddLines('a'.repeat(300))[0]).toHaveLength(200);
    expect(parseQuickAddLines(Array.from({ length: 600 }, (_, i) => `t${i}`).join('\n'))).toHaveLength(500);
  });
});

describe('takeQuickAddLines', () => {
  it('takes every cleaned line when within the limits and leaves nothing behind', () => {
    expect(takeQuickAddLines('- a\n\n2. b')).toEqual({ names: ['a', 'b'], taken: '- a\n\n2. b', rest: '', tooLong: false });
  });
  it('takes the first 500 names and keeps the remaining lines as they were typed', () => {
    const lines = Array.from({ length: 503 }, (_, i) => `- t${i}`);
    const result = takeQuickAddLines(lines.join('\n'));
    expect(result.names).toHaveLength(500);
    expect(result.names[499]).toBe('t499');
    expect(result.taken).toBe(lines.slice(0, 500).join('\n'));
    expect(result.rest).toBe(lines.slice(500).join('\n'));
  });
  it('never cuts a long name; it flags it instead', () => {
    const result = takeQuickAddLines(`ok\n${'a'.repeat(201)}`);
    expect(result.tooLong).toBe(true);
    expect(result.names[1]).toHaveLength(201);
    expect(takeQuickAddLines(` ${'a'.repeat(200)} `).tooLong).toBe(false);
  });
});
