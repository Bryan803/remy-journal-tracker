'use client';

import { useEffect, useRef } from 'react';
import { Annotation, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { livePreview } from './live-preview';
import { wrapSelection } from './helpers';
import './editor.css';

const externalChange = Annotation.define<boolean>();

function formatSelection(view: EditorView, mark: '**' | '_' | 'link') {
  const next = wrapSelection(view.state.doc.toString(), view.state.selection.main, mark);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next.text }, selection: { anchor: next.from, head: next.to } });
  view.focus();
  return true;
}

export default function LiveMarkdownEditor({ value, onChange, placeholder: placeholderText = 'Write your thoughts for today...' }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorView | null>(null);
  const initialValue = useRef(value);
  const changeRef = useRef(onChange);
  useEffect(() => { changeRef.current = onChange; }, [onChange]);
  useEffect(() => {
    const view = new EditorView({ parent: containerRef.current!, state: EditorState.create({ doc: initialValue.current, extensions: [
      markdown({ extensions: GFM }), history(), livePreview, EditorView.lineWrapping,
      placeholder(placeholderText), EditorView.contentAttributes.of({ 'aria-label': 'Journal writing', spellcheck: 'true' }),
      keymap.of([{ key: 'Mod-b', run: (view) => formatSelection(view, '**') }, { key: 'Mod-i', run: (view) => formatSelection(view, '_') }, { key: 'Mod-k', run: (view) => formatSelection(view, 'link') }, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of((update) => { if (update.docChanged && !update.transactions.some((t) => t.annotation(externalChange))) changeRef.current(update.state.doc.toString()); }),
    ] }) });
    editorRef.current = view;
    return () => { view.destroy(); editorRef.current = null; };
  }, [placeholderText]);
  useEffect(() => {
    const view = editorRef.current;
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, annotations: externalChange.of(true) });
  }, [value]);
  return <div className="live-markdown-editor">
    <div role="toolbar" aria-label="Writing tools" className="flex flex-wrap gap-1 border-b border-[var(--border)] p-2">
      {([['Bold', '**'], ['Italic', '_'], ['Link', 'link']] as const).map(([label, mark]) => <button key={label} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (editorRef.current) formatSelection(editorRef.current, mark); }} className="min-h-11 rounded-xl px-3 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--secondary)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{label}</button>)}
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { const view = editorRef.current; if (!view) return; const from = view.state.doc.lineAt(view.state.selection.main.head).from; view.dispatch({ changes: { from, insert: '- [ ] ' }, selection: { anchor: from + 6 } }); view.focus(); }} className="min-h-11 rounded-xl px-3 text-sm font-medium hover:bg-[var(--secondary)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Checklist</button>
    </div>
    <div ref={containerRef} />
  </div>;
}
