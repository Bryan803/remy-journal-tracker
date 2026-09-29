import { expect, it } from 'vitest';
import { previewRanges, toggleTaskAt, wrapSelection } from '@/components/journal/editor/helpers';
it('toggles only the task on the requested line', () => {
  expect(toggleTaskAt('Intro\n- [ ] task\n- [x] other', 10)).toBe('Intro\n- [x] task\n- [x] other');
  expect(toggleTaskAt('- [X] task', 3)).toBe('- [ ] task');
  expect(toggleTaskAt('Plain [ ] text', 3)).toBe('Plain [ ] text');
});
it('wraps and unwraps a selection and selects a new link destination', () => {
  const wrapped = wrapSelection('hello', { from: 0, to: 5 }, '**');
  expect(wrapped.text).toBe('**hello**');
  expect(wrapSelection(wrapped.text, wrapped, '**').text).toBe('hello');
  const link = wrapSelection('hello', { from: 0, to: 5 }, 'link');
  expect(link.text.slice(link.from, link.to)).toBe('https://');
});
it('hides syntax only off the active line and leaves fenced code untouched', () => {
  const text = '## Hi\n\n**bold** _italic_ `code` [link](https://example.com)\n\n- [ ] task\n\n| A | B |\n| --- | --- |\n| C | D |';
  const ranges = previewRanges(text, 0);
  expect(ranges.some((r) => r.kind === 'hidden' && r.from === 0)).toBe(false);
  expect(ranges.some((r) => r.kind === 'task')).toBe(true);
  expect(ranges.some((r) => r.kind === 'table')).toBe(true);
  expect(previewRanges('```\n**raw**\n```\n\n', 17).some((r) => r.kind === 'hidden')).toBe(false);
});
