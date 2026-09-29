import { StateField, type EditorState, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { previewRanges, toggleTaskAt } from './helpers';

class TaskCheckbox extends WidgetType {
  constructor(readonly pos: number, readonly checked: boolean) { super(); }
  eq(other: TaskCheckbox) { return other.pos === this.pos && other.checked === this.checked; }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox'; input.checked = this.checked; input.className = 'cm-live-task';
    input.setAttribute('aria-label', `Complete ${view.state.doc.lineAt(this.pos).text.replace(/^\s*[-*+] \[[ xX]\]\s*/, '')}`);
    input.addEventListener('mousedown', (event) => event.preventDefault());
    input.addEventListener('change', () => {
      const text = view.state.doc.toString();
      const next = toggleTaskAt(text, this.pos);
      const at = this.pos + 1;
      if (text !== next) view.dispatch({ changes: { from: at, to: at + 1, insert: next[at] } });
    });
    return input;
  }
  ignoreEvent() { return true; }
}

class TablePreview extends WidgetType {
  constructor(readonly text: string, readonly pos: number) { super(); }
  eq(other: TablePreview) { return other.text === this.text && other.pos === this.pos; }
  toDOM(view: EditorView) {
    const wrapper = document.createElement('div'); wrapper.className = 'cm-live-table'; wrapper.tabIndex = 0; wrapper.setAttribute('role', 'button'); wrapper.setAttribute('aria-label', 'Edit Markdown table');
    const table = document.createElement('table');
    const lines = this.text.split('\n');
    lines.forEach((line, index) => {
      if (index === 1) return;
      const row = document.createElement('tr');
      line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).forEach((text) => {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        cell.textContent = text.trim().replace(/\\\|/g, '|'); row.appendChild(cell);
      });
      table.appendChild(row);
    });
    wrapper.appendChild(table);
    const edit = () => { view.dispatch({ selection: { anchor: this.pos } }); view.focus(); };
    wrapper.addEventListener('mousedown', (event) => { event.preventDefault(); edit(); });
    wrapper.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); edit(); } });
    return wrapper;
  }
  ignoreEvent() { return true; }
}

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  // ponytail: whole-document preview; use incremental/viewport ranges if large journals lag.
  for (const range of previewRanges(state.doc.toString(), state.selection.main.head)) {
    if (range.kind === 'style') ranges.push(Decoration.mark({ class: range.className }).range(range.from, range.to));
    else if (range.kind === 'task') ranges.push(Decoration.replace({ widget: new TaskCheckbox(range.from, Boolean(range.checked)) }).range(range.from, range.to));
    else if (range.kind === 'table') ranges.push(Decoration.replace({ widget: new TablePreview(range.text!, range.from), block: true }).range(range.from, range.to));
    else ranges.push(Decoration.replace({}).range(range.from, range.to));
  }
  return Decoration.set(ranges, true);
}

export const livePreview = StateField.define<DecorationSet>({
  create: decorations,
  update: (value, transaction) => transaction.docChanged || transaction.selection ? decorations(transaction.state) : value,
  provide: (field) => EditorView.decorations.from(field),
});
