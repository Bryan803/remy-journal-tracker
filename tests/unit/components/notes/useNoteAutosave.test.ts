import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNoteAutosave, type NoteContent } from '@/components/notes/useNoteAutosave';
import type { Note } from '@/types/database';

type Result = { data: Note | null; error: Error | null };

/** Every request waits until the test answers it; `stored` is what the server last accepted. */
function server() {
  const requests: Array<{ body: string; succeed: () => void; fail: () => void }> = [];
  const state = { stored: 'base' };
  const save = vi.fn((id: string, content: NoteContent) => new Promise<Result>((resolve) => {
    requests.push({
      body: content.body,
      succeed: () => { state.stored = content.body; resolve({ data: { id, ...content } as Note, error: null }); },
      fail: () => resolve({ data: null, error: new Error('down') }),
    });
  }));
  return { requests, state, save };
}

const text = (body: string): NoteContent => ({ title: 'Title', body });

function open(id: string, save: ReturnType<typeof server>['save'], body: string, confirmed = body) {
  return renderHook(() => useNoteAutosave(id, text(body), save, () => {}, { confirmed: text(confirmed) }));
}

/** Answers requests in the order they were made, until none is left unanswered. */
async function answerAll(requests: ReturnType<typeof server>['requests'], from = 0) {
  for (let index = from; index < requests.length; index += 1) {
    await act(async () => { requests[index].succeed(); });
  }
}

describe('useNoteAutosave', () => {
  it('a reopened note never lets the earlier view overwrite its newer text', async () => {
    const { requests, state, save } = server();
    const old = open('reopen', save, 'base');
    act(() => { old.result.current.change(text('A')); void old.result.current.flush(); });
    act(() => { old.result.current.change(text('A2')); });
    old.unmount();

    const current = open('reopen', save, 'A2', 'base');
    act(() => { current.result.current.change(text('A3')); void current.result.current.flush(); });
    await answerAll(requests);

    expect(state.stored).toBe('A3');
    current.unmount();
  });

  it('typing back to the earlier text while the old save runs still ends with that text', async () => {
    const { requests, state, save } = server();
    const old = open('typed-back', save, 'base');
    act(() => { old.result.current.change(text('A')); void old.result.current.flush(); });
    old.unmount();

    const current = open('typed-back', save, 'A', 'base');
    act(() => { current.result.current.change(text('base')); void current.result.current.flush(); });
    await answerAll(requests);

    expect(state.stored).toBe('base');
    current.unmount();
  });

  it('a view opened on older text and left untouched sends nothing over the running save', async () => {
    const { requests, state, save } = server();
    const old = open('untouched', save, 'base');
    act(() => { old.result.current.change(text('A')); void old.result.current.flush(); });
    old.unmount();

    open('untouched', save, 'base').unmount();
    await answerAll(requests);

    expect(state.stored).toBe('A');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a failed earlier save does not block the next one', async () => {
    const { requests, state, save } = server();
    const old = open('failed-old', save, 'base');
    act(() => { old.result.current.change(text('A')); void old.result.current.flush(); });
    old.unmount();

    const current = open('failed-old', save, 'A', 'base');
    act(() => { current.result.current.change(text('A3')); void current.result.current.flush(); });
    await act(async () => { requests[0].fail(); });
    await answerAll(requests, 1);

    expect(state.stored).toBe('A3');
    expect(current.result.current.status).toBe('saved');
    current.unmount();
  });

  it('a rejected save shows the error and Retry sends the draft again', async () => {
    const save = vi.fn<(id: string, content: NoteContent) => Promise<Result>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (id, content) => ({ data: { id, ...content } as Note, error: null }));
    const view = renderHook(() => useNoteAutosave('rejected', text('base'), save, () => {}));
    act(() => { view.result.current.change(text('Draft')); });

    await act(async () => { await expect(view.result.current.flush()).resolves.toBe('error'); });
    expect(view.result.current.status).toBe('error');

    await act(async () => { await view.result.current.flush(); });
    expect(save).toHaveBeenLastCalledWith('rejected', text('Draft'));
    expect(view.result.current.status).toBe('saved');
  });
});
