import { GFM, parser } from '@lezer/markdown';

const markdownParser = parser.configure(GFM);
export interface TextRange { from: number; to: number }
export interface PreviewRange extends TextRange { kind: 'hidden' | 'style' | 'task' | 'table'; className?: string; checked?: boolean; text?: string }

export function toggleTaskAt(text: string, pos: number): string {
  const start = pos > 0 ? text.lastIndexOf('\n', pos - 1) + 1 : 0;
  const end = text.indexOf('\n', start);
  const line = text.slice(start, end < 0 ? text.length : end);
  const match = /^\s*[-*+] \[([ xX])\]/.exec(line);
  if (!match) return text;
  const at = start + match[0].length - 2;
  return text.slice(0, at) + (match[1] === ' ' ? 'x' : ' ') + text.slice(at + 1);
}

export function wrapSelection(text: string, range: TextRange, mark: '**' | '_' | '`' | 'link') {
  const selected = text.slice(range.from, range.to);
  if (mark === 'link') {
    const label = selected || 'link';
    const value = `[${label}](https://)`;
    const from = range.from + label.length + 3;
    return { text: text.slice(0, range.from) + value + text.slice(range.to), from, to: from + 8 };
  }
  if (text.slice(Math.max(0, range.from - mark.length), range.from) === mark && text.slice(range.to, range.to + mark.length) === mark) {
    return { text: text.slice(0, range.from - mark.length) + selected + text.slice(range.to + mark.length), from: range.from - mark.length, to: range.to - mark.length };
  }
  return { text: text.slice(0, range.from) + mark + selected + mark + text.slice(range.to), from: range.from + mark.length, to: range.to + mark.length };
}

export function previewRanges(text: string, cursor: number): PreviewRange[] {
  const activeFrom = cursor > 0 ? text.lastIndexOf('\n', cursor - 1) + 1 : 0;
  const next = text.indexOf('\n', cursor);
  const activeTo = next < 0 ? text.length : next;
  const ranges: PreviewRange[] = [];
  markdownParser.parse(text).iterate({ enter(node) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return false;
    const active = node.from <= activeTo && node.to > activeFrom;
    const heading = /^ATXHeading([1-6])$/.exec(node.name);
    const className = heading ? `cm-live-heading-${heading[1]}` : ({ StrongEmphasis: 'cm-live-bold', Emphasis: 'cm-live-italic', InlineCode: 'cm-live-code', Link: 'cm-live-link' } as Record<string, string>)[node.name];
    if (className) ranges.push({ from: node.from, to: node.to, kind: 'style', className });
    if (node.name === 'Table' && !active) { ranges.push({ from: node.from, to: node.to, kind: 'table', text: text.slice(node.from, node.to) }); return false; }
    if (!active && node.name === 'TaskMarker') ranges.push({ from: node.from, to: node.to, kind: 'task', checked: text.slice(node.from, node.to).toLowerCase() === '[x]' });
    if (!active && ['HeaderMark', 'EmphasisMark', 'CodeMark', 'LinkMark'].includes(node.name)) ranges.push({ from: node.from, to: node.to + (node.name === 'HeaderMark' && text[node.to] === ' ' ? 1 : 0), kind: 'hidden' });
    if (!active && node.name === 'URL' && node.node.parent?.name === 'Link') ranges.push({ from: node.from, to: node.to, kind: 'hidden' });
  } });
  return ranges;
}
