import { describe, expect, it } from 'vitest';
import { parseTaskList, serializeTaskList } from '@/lib/tasks/io';

describe('parseTaskList', () => {
  it('txt: reads effort after the last pipe only when it is an integer 1–5', () => {
    const { items } = parseTaskList('Buy milk | 3\nCall plumber\nName | with | pipes | 5\nLoose | note', 'txt');
    expect(items).toEqual([
      { name: 'Buy milk', effort: 3 },
      { name: 'Call plumber', effort: null },
      { name: 'Name | with | pipes', effort: 5 },
      { name: 'Loose | note', effort: null }, // trailing "note" isn't 1–5, so the whole line is the name
    ]);
  });

  it('txt: skips blank lines', () => {
    const { items } = parseTaskList('\nAlpha\n\n  \nBeta | 2\n', 'txt');
    expect(items).toEqual([{ name: 'Alpha', effort: null }, { name: 'Beta', effort: 2 }]);
  });

  it('md: strips list markers and checkboxes', () => {
    const { items } = parseTaskList('- [ ] Todo one | 1\n- [x] Done two\n- Bare dash | 4\n* Star item', 'md');
    expect(items).toEqual([
      { name: 'Todo one', effort: 1 },
      { name: 'Done two', effort: null },
      { name: 'Bare dash', effort: 4 },
      { name: 'Star item', effort: null },
    ]);
  });

  it('csv: honours an optional header and quoted fields', () => {
    const { items } = parseTaskList('name,effort\n"Groceries, weekly",2\nPlain task\n"Says ""hi""",5', 'csv');
    expect(items).toEqual([
      { name: 'Groceries, weekly', effort: 2 },
      { name: 'Plain task', effort: null },
      { name: 'Says "hi"', effort: 5 },
    ]);
  });

  it('csv: treats a first row that is not the header as data', () => {
    const { items } = parseTaskList('First task,3\nSecond task', 'csv');
    expect(items).toEqual([{ name: 'First task', effort: 3 }, { name: 'Second task', effort: null }]);
  });

  it('rejects an out-of-range effort by treating it as no effort (txt)', () => {
    const { items } = parseTaskList('Task | 6\nTask2 | 0', 'txt');
    expect(items).toEqual([{ name: 'Task | 6', effort: null }, { name: 'Task2 | 0', effort: null }]);
  });

  it('reports names longer than 200 characters as errors and does not import them', () => {
    const longName = 'x'.repeat(201);
    const { items, errors } = parseTaskList(`Short\n${longName}`, 'txt');
    expect(items).toEqual([{ name: 'Short', effort: null }]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/200 characters/);
  });

  it('dedupes case-insensitively and trimmed, keeping the first occurrence', () => {
    const { items } = parseTaskList('Water plants | 2\n  water plants  \nWATER PLANTS | 5', 'txt');
    expect(items).toEqual([{ name: 'Water plants', effort: 2 }]);
  });
});

describe('serializeTaskList round-trips', () => {
  const tasks = [{ name: 'Buy milk', effort: 3 }, { name: 'Call plumber', effort: null }, { name: 'Groceries, weekly', effort: 2 }];

  it.each(['txt', 'md', 'csv'] as const)('%s export re-imports to the same items', (format) => {
    const text = serializeTaskList(tasks, format);
    const { items, errors } = parseTaskList(text, format);
    expect(errors).toEqual([]);
    expect(items).toEqual(tasks);
  });
});
