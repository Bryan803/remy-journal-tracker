'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '@/types/database';

export const AUTOSAVE_DELAY_MS = 800;

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'needs-title';
export type FlushResult = 'saved' | 'error' | 'needs-title';

export interface NoteContent {
  title: string;
  body: string;
}

type SaveContent = (id: string, content: NoteContent) => Promise<{ data: Note | null; error: Error | null }>;

const same = (a: NoteContent, b: NoteContent) => a.title === b.title && a.body === b.body;

export interface AutosaveOptions {
  /** Server-confirmed content. Defaults to `initial`; when they differ the note opens dirty and is resent. */
  confirmed?: NoteContent;
  /** False once the note has left the list (deleted, private, reminder): leaving then sends nothing. */
  isListed?: () => boolean;
  /** The save made when leaving the note (switching notes, unmount) failed. */
  onLeaveError?: () => void;
}

/**
 * Debounced, strictly sequenced autosave for one note. Only one request is ever in flight; edits made
 * while it runs are sent after it returns, so an older save can never land after (and overwrite) a newer
 * one, and a late response never touches the text being edited.
 */
export function useNoteAutosave(
  noteId: string,
  initial: NoteContent,
  save: SaveContent,
  onSaved: (note: Note) => void,
  options: AutosaveOptions = {},
) {
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const latest = useRef(initial);
  const saved = useRef(options.confirmed ?? initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef(save);
  const onSavedRef = useRef(onSaved);
  const optionsRef = useRef(options);
  useEffect(() => {
    saveRef.current = save;
    onSavedRef.current = onSaved;
    optionsRef.current = options;
  });

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const running = useRef<Promise<FlushResult> | null>(null);

  // One request at a time; keeps going while newer text arrived during the last request
  // (unless a debounce timer is pending, which will call flush itself).
  const run = useCallback(async (): Promise<FlushResult> => {
    for (;;) {
      const typed = latest.current;
      // An empty title is never saved; the body still is (under the last saved title) so nothing is lost.
      const content = typed.title.trim() ? typed : { title: saved.current.title, body: typed.body };
      if (same(content, saved.current)) {
        if (!typed.title.trim()) {
          setStatus('needs-title');
          return 'needs-title';
        }
        if (!timer.current) setStatus((current) => (current === 'saving' ? 'saved' : current));
        return 'saved';
      }
      setStatus('saving');
      const result = await saveRef.current(noteId, { title: content.title, body: content.body });
      if (result.error || !result.data) {
        setStatus('error');
        return 'error';
      }
      saved.current = content;
      setSavedAt(Date.now());
      onSavedRef.current(result.data);
      if (timer.current) return 'saved';
    }
  }, [noteId]);

  /** Save now. Resolves once everything typed so far is saved (or the save failed). */
  const flush = useCallback((): Promise<FlushResult> => {
    clearTimer();
    // A running loop re-reads `latest` after its request, so joining it covers the newest text too.
    if (running.current) return running.current;
    const promise = run().finally(() => { running.current = null; });
    running.current = promise;
    return promise;
  }, [run]);

  const change = useCallback((content: NoteContent) => {
    latest.current = content;
    clearTimer();
    if (!content.title.trim()) {
      setStatus('needs-title');
      return;
    }
    setStatus((current) => (current === 'needs-title' || current === 'saved' ? 'idle' : current));
    timer.current = setTimeout(() => { void flush(); }, AUTOSAVE_DELAY_MS);
  }, [flush]);

  /**
   * Another save (the sheet, Move to Private, Delete) has superseded this view's text: drop the pending
   * debounce and treat what was typed as handled, so leaving the note sends nothing over the newer save.
   */
  const markSaved = useCallback(() => {
    clearTimer();
    saved.current = latest.current;
  }, []);

  // Opened with text the server never confirmed (an earlier save failed): send it again.
  useEffect(() => {
    if (!same(latest.current, saved.current) && latest.current.title.trim()) {
      timer.current = setTimeout(() => { void flush(); }, AUTOSAVE_DELAY_MS);
    }
  }, [flush]);

  // Best effort when the tab is hidden or the page is going away (mobile browsers may never unload).
  useEffect(() => {
    const onPageHide = () => { void flush(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') void flush(); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flush]);

  // Leaving the note (another note, unmount) sends anything not yet saved, unless the note left the list.
  useEffect(() => () => {
    const { isListed } = optionsRef.current;
    if (isListed && !isListed()) {
      clearTimer();
      return;
    }
    void flush().then((result) => {
      if (result === 'error') optionsRef.current.onLeaveError?.();
    });
  }, [flush]);

  return { status, savedAt, change, flush, markSaved };
}
