import { describe, expect, it } from 'vitest';
import { detectTaskListFormat, parseTaskList, serializeTaskList } from '@/lib/tasks/io';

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

describe('auto format detection', () => {
  const sample = [
    'emacs', 'pak karto', 'thesis', 'fix reminders (re;)', 'pending sort to playlists',
    'claude api for sorting music?', 'work done yesterday', 'add weeklys for games',
  ];

  it('auto parses the sample list to 8 items verbatim', () => {
    const { items, errors } = parseTaskList(`${sample.join('\r\n')}\r\n\r\n`, 'auto');
    expect(errors).toEqual([]);
    expect(items.map((item) => item.name)).toEqual(sample);
  });

  it('detects md from "- [ ]" lines', () => {
    expect(detectTaskListFormat('- [ ] one\n- [x] two')).toBe('md');
    expect(detectTaskListFormat('plain\n1. numbered')).toBe('md');
    expect(detectTaskListFormat('+ plus')).toBe('md');
    expect(parseTaskList('- [ ] one | 2\n1. two', 'auto').items).toEqual([
      { name: 'one', effort: 2 },
      { name: 'two', effort: null },
    ]);
  });

  it('detects csv only with name,effort header or ≥2 lines with equal comma columns', () => {
    expect(detectTaskListFormat('Name,Effort\nA,1')).toBe('csv');
    expect(detectTaskListFormat('name,tags\n')).toBe('csv');
    expect(detectTaskListFormat('a,1\nb,2')).toBe('csv');
    expect(detectTaskListFormat('a,1\nb')).toBe('txt');
    expect(detectTaskListFormat('a,1')).toBe('txt');
    expect(detectTaskListFormat('name')).toBe('txt');
  });

  it('"buy milk, eggs" single line in auto → txt', () => {
    expect(parseTaskList('buy milk, eggs', 'auto').items).toEqual([{ name: 'buy milk, eggs', effort: null }]);
  });
});

describe('csv with backlog fields', () => {
  it('csv export/import round-trips name,effort,priority,due_date,tags (tags ";"-joined)', () => {
    const tasks = [
      { name: 'Plan, trip', effort: 3, priority: 'high' as const, due_date: '2026-12-01', tags: ['home', 'fun'] },
      { name: 'Plain', effort: null },
    ];
    const text = serializeTaskList(tasks, 'csv');
    expect(text.split('\n')[0]).toBe('name,effort,priority,due_date,tags');
    expect(text).toContain('home;fun');
    const { items, errors } = parseTaskList(text, 'csv');
    expect(errors).toEqual([]);
    expect(items).toEqual(tasks);
  });

  it('accepts any subset/order of columns and ignores unknown ones', () => {
    const { items } = parseTaskList('tags,junk,name,due_date\na;b,x,Task,2026-01-02', 'csv');
    expect(items).toEqual([{ name: 'Task', effort: null, tags: ['a', 'b'], due_date: '2026-01-02' }]);
  });

  it('reports bad priority/date rows as errors without throwing', () => {
    const { items, errors } = parseTaskList('name,priority,due_date\nA,urgent,\nB,low,2026-13-40\nC,low,2026-02-03', 'csv');
    expect(items).toEqual([{ name: 'C', effort: null, priority: 'low', due_date: '2026-02-03' }]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^Line 2:/);
  });

  it('validates and normalizes csv tags like the server (bad tag → Line N error)', () => {
    const long = 'x'.repeat(33);
    const { items, errors } = parseTaskList(`name,tags\nA,Work; work ;HOME\nB,ok;${long}\nC,`, 'csv');
    expect(items).toEqual([{ name: 'A', effort: null, tags: ['work', 'home'] }, { name: 'C', effort: null }]);
    expect(errors).toEqual([expect.stringMatching(/^Line 3: .*32/)]);
  });
});

describe('txt/md export unchanged', () => {
  it('ignores new fields', () => {
    const tasks = [{ name: 'A', effort: 2, priority: 'high' as const, tags: ['x'] }, { name: 'B', effort: null }];
    expect(serializeTaskList(tasks, 'txt')).toBe('A | 2\nB');
    expect(serializeTaskList(tasks, 'md')).toBe('- [ ] A | 2\n- [ ] B');
  });
});

describe('serializeTaskList completion and csv round-trip', () => {
  it('md writes [x] for done tasks and [ ] for open ones', () => {
    expect(serializeTaskList([{ name: 'A', effort: null, completed: true }, { name: 'B', effort: 2 }], 'md')).toBe('- [x] A\n- [ ] B | 2');
  });
  it('csv keeps its header and round-trips', () => {
    const items = [{ name: 'A, b', effort: 3, priority: 'high' as const, due_date: '2026-11-20', tags: ['x', 'y'] }];
    const text = serializeTaskList(items, 'csv');
    expect(text.split('\n')[0]).toBe('name,effort,priority,due_date,tags');
    expect(parseTaskList(text, 'csv').items).toEqual(items);
  });
});

describe('csv cells that span lines', () => {
  it.each(['\n', '\r\n'])('reads a quoted multi-line cell as one task (%j)', (eol) => {
    const text = ['name,effort', '"First, ""big""', 'Second",2', 'Plain,1'].join(eol);
    expect(parseTaskList(text, 'csv')).toEqual({ items: [{ name: `First, "big"${eol}Second`, effort: 2 }, { name: 'Plain', effort: 1 }], errors: [] });
    expect(detectTaskListFormat(text)).toBe('csv');
  });

  it('exports and re-imports a name with a line break unchanged', () => {
    const items = [{ name: 'First\nSecond', effort: null }, { name: 'Next', effort: 4 }];
    expect(parseTaskList(serializeTaskList(items, 'csv'), 'csv')).toEqual({ items, errors: [] });
  });

  it.each(['txt', 'md'] as const)('writes such a name on one line in %s, so it stays one task', (format) => {
    const text = serializeTaskList([{ name: 'Call\nthe plumber', effort: null }], format);
    expect(parseTaskList(text, format).items.map((item) => item.name)).toEqual(['Call the plumber']);
  });

  it('counts errors by line in the file', () => {
    expect(parseTaskList('name,priority\n"A\nB",low\nC,urgent', 'csv').errors).toEqual(['Line 4: invalid priority "urgent".']);
  });

  it('reports a quote that never closes and still reads the lines after it', () => {
    const { items, errors } = parseTaskList('name,effort\nA,1\n"B,2\nC,3', 'csv');
    expect(items).toEqual([{ name: 'A', effort: 1 }, { name: 'C', effort: 3 }]);
    expect(errors).toEqual([expect.stringMatching(/^Line 3: .*quote/)]);
  });

  it('keeps a quote mark inside unquoted text', () => {
    expect(parseTaskList('name,effort\nBuy 5" pipe,1\nPaint,2', 'csv')).toEqual({ items: [{ name: 'Buy 5" pipe', effort: 1 }, { name: 'Paint', effort: 2 }], errors: [] });
  });
});

describe('csv text that looks like a formula', () => {
  const items = [
    { name: '=HYPERLINK("http://x.test","a")', effort: null, tags: ['=1+1', 'b'] },
    { name: '-5 degrees', effort: 2 }, { name: '+1', effort: null }, { name: '@home', effort: null }, { name: "'=quoted", effort: null },
  ];

  it('is exported as plain text and comes back unchanged', () => {
    const text = serializeTaskList(items, 'csv');
    expect(text.split('\n').slice(1)).toEqual([
      `"'=HYPERLINK(""http://x.test"",""a"")",,,,'=1+1;b`, "'-5 degrees,2,,,", "'+1,,,,", "'@home,,,,", "''=quoted,,,,",
    ]);
    expect(parseTaskList(text, 'csv')).toEqual({ items, errors: [] });
  });
});

describe('txt/md names that end like an effort', () => {
  it.each(['txt', 'md'] as const)('%s round-trips them', (format) => {
    const items = [{ name: 'Budget | 3', effort: null }, { name: 'Plan | 3', effort: 2 }, { name: 'Odd | 4 |', effort: null }, { name: 'Loose |', effort: null }];
    expect(parseTaskList(serializeTaskList(items, format), format)).toEqual({ items, errors: [] });
  });
});
