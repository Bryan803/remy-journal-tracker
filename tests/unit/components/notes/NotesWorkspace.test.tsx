import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotesWorkspace } from '@/components/notes/NotesWorkspace';
import { ToastProvider } from '@/components/ui/Toast';
import { deleteNote, saveNote, setNotePinned, setNoteStatus, updateNoteContent } from '@/actions/notes';
import type { Note } from '@/types/database';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock('@/actions/notes', () => ({
  saveNote: vi.fn(),
  setNoteStatus: vi.fn(),
  setNotePinned: vi.fn(),
  deleteNote: vi.fn(),
  updateNoteContent: vi.fn(),
}));

const TZ = 'Asia/Jakarta';
const TODAY = '2026-11-15';

function note(overrides: Partial<Note>): Note {
  return {
    id: 'n',
    user_id: 'user-1',
    title: 'Untitled',
    body: '',
    type: 'regular',
    reminder_at: null,
    is_pinned: false,
    is_completed: false,
    is_dismissed: false,
    is_private: false,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

const soup = note({ id: 'note-soup', title: 'Soup that worked', body: 'Leek, potato, a spoon of white miso.', updated_at: '2026-11-14T10:00:00.000Z' });
const gifts = note({ id: 'note-gifts', title: 'Gift ideas', body: 'A good notebook.', updated_at: '2026-11-12T10:00:00.000Z' });
const dentist = note({
  id: 'rem-dentist',
  type: 'reminder',
  title: 'Call the dentist to rebook',
  body: 'Ask for an early slot.',
  // 12 Nov 10:00 in Jakarta (UTC+7) -> 3 days late on 15 Nov.
  reminder_at: '2026-11-12T03:00:00.000Z',
});
const fern = note({ id: 'rem-fern', type: 'reminder', title: 'Water the fern', reminder_at: '2026-11-20T05:00:00.000Z' });

function renderWorkspace(notes: Note[] = [soup, gifts, dentist, fern]) {
  return render(
    <ToastProvider>
      <NotesWorkspace initialNotes={notes} timeZone={TZ} todayKey={TODAY} />
    </ToastProvider>,
  );
}

/** jsdom has no matchMedia; phone (< lg) unless told otherwise. */
function setViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1024px') ? desktop : query.includes('max-width: 1023px') ? !desktop : false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function openSoup() {
  fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
}

function notesList() {
  return screen.getByRole('list', { name: 'Notes' });
}

// Closing a note the page pushed calls history.back(); jsdom delivers that popstate two timer tasks
// later. If a test ends first, it lands on the next test's fresh workspace (which did not ask for it) and
// moves focus to the search field. Track real (trusted) Back traversals and let each one land while the
// workspace that started it is still mounted; this afterEach runs before Testing Library's cleanup.
let pendingBacks = 0;
const onTrustedPop = (event: PopStateEvent) => {
  if (event.isTrusted && pendingBacks > 0) pendingBacks -= 1;
};
beforeEach(() => {
  pendingBacks = 0;
  const back = History.prototype.back;
  vi.spyOn(window.history, 'back').mockImplementation(function (this: History) {
    pendingBacks += 1;
    back.call(this);
  });
  window.addEventListener('popstate', onTrustedPop);
});
afterEach(async () => {
  await waitFor(() => expect(pendingBacks).toBe(0));
  window.removeEventListener('popstate', onTrustedPop);
  vi.mocked(window.history.back).mockRestore();
});

describe('NotesWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/notes');
    setViewport(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.mocked(updateNoteContent).mockImplementation(async (id, content) => ({ data: { ...soup, id, ...content, updated_at: '2026-11-15T09:00:00.000Z' } as Note, error: null }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('notes and reminders render in separate regions', () => {
    renderWorkspace();
    const band = screen.getByRole('region', { name: /Coming up/ });
    expect(within(band).getByText('Call the dentist to rebook')).toBeInTheDocument();
    expect(within(band).queryByText('Soup that worked')).not.toBeInTheDocument();
    expect(within(notesList()).getByText('Soup that worked')).toBeInTheDocument();
    expect(within(notesList()).queryByText('Call the dentist to rebook')).not.toBeInTheDocument();
    // Row reading order: most recently updated first.
    const rows = within(notesList()).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Soup that worked');
    expect(rows[1]).toHaveTextContent('Gift ideas');
  });

  it('overdue reminder shows LateBadge', () => {
    renderWorkspace();
    const band = screen.getByRole('region', { name: /Coming up/ });
    const tiles = within(band).getAllByRole('listitem');
    // Overdue first.
    expect(tiles[0]).toHaveTextContent('Call the dentist to rebook');
    expect(within(tiles[0]).getByText('Late 3 days')).toBeInTheDocument();
    expect(within(tiles[1]).queryByText(/Late/)).not.toBeInTheDocument();
  });

  it('search filters by title/body', () => {
    renderWorkspace();
    const search = screen.getByRole('searchbox', { name: 'Search notes' });
    fireEvent.change(search, { target: { value: 'miso' } });
    expect(within(notesList()).getByText('Soup that worked')).toBeInTheDocument();
    expect(within(notesList()).queryByText('Gift ideas')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'GIFT' } });
    expect(within(notesList()).getByText('Gift ideas')).toBeInTheDocument();
    expect(within(notesList()).queryByText('Soup that worked')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing like this' } });
    expect(screen.getByText(/No notes match/, { selector: 'p:not([role="status"])' })).toBeInTheDocument();
  });

  it('pin moves note to pinned group', async () => {
    vi.mocked(setNotePinned).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    const pin = screen.getByRole('button', { name: 'Pin' });
    expect(pin).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pin);
    expect(setNotePinned).toHaveBeenCalledWith('note-gifts', true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pin' })).toHaveAttribute('aria-pressed', 'true'));
    const rows = within(notesList()).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Gift ideas');
    expect(within(rows[0]).getByText('Pinned')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Pinned/ }));
    expect(within(notesList()).getAllByRole('listitem')).toHaveLength(1);
  });

  it('delete asks for confirmation', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(deleteNote).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Delete this note?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith('note-soup'));
    await waitFor(() => expect(within(notesList()).queryByText('Soup that worked')).not.toBeInTheDocument());
    expect(await screen.findByText('Note deleted.')).toBeInTheDocument();
  });

  it('delete from the reminder sheet also asks for confirmation', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /Edit reminder: Call the dentist/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit reminder' })).getByRole('button', { name: 'Delete' }));
    expect(deleteNote).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this reminder?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith('rem-dentist'));
  });

  it('edit opens the single editor with values', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /Edit reminder: Call the dentist/ }));
    const sheet = screen.getByRole('dialog', { name: 'Edit reminder' });
    expect(within(sheet).getByRole('textbox', { name: 'Title' })).toHaveValue('Call the dentist to rebook');
    expect(within(sheet).getByRole('textbox', { name: 'Details' })).toHaveValue('Ask for an early slot.');
    expect(within(sheet).getByRole('radio', { name: 'Reminder' })).toHaveAttribute('aria-checked', 'true');
    // Local date/time in the profile time zone, not the browser's.
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-12');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('10:00');
  });

  it('New opens the sheet; Note/Reminder switch shows When only for Reminder', () => {
    renderWorkspace([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    expect(within(sheet).getByRole('radio', { name: 'Note' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sheet).queryByRole('group', { name: 'When' })).not.toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Reminder' }));
    const when = within(sheet).getByRole('group', { name: 'When' });
    expect(within(when).getByRole('button', { name: 'Tomorrow 09:00' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('quick-add reminder for date D stores local-day instant (no UTC shift)', async () => {
    vi.mocked(saveNote).mockImplementation(async (input) => ({ data: note({ ...input, id: 'new', reminder_at: input.reminder_at ?? null }), error: null }));
    renderWorkspace([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    let sheet = screen.getByRole('dialog', { name: 'New note' });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Reminder' }));
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title' }), { target: { value: 'Send the photos' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Tomorrow 09:00' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    // 16 Nov 09:00 in Jakarta (UTC+7) = 02:00Z on the same calendar day.
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Send the photos', type: 'reminder', reminder_at: '2026-11-16T02:00:00.000Z', is_pinned: false, is_private: false }),
      undefined,
    ));

    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    sheet = screen.getByRole('dialog', { name: 'New note' });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Reminder' }));
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title' }), { target: { value: 'Pay the bill' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Pick…' }));
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-20' } });
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '00:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    // Local 20 Nov 00:30 is 19 Nov 17:30Z; new Date('2026-11-20') would have produced 20 Nov 00:00Z.
    await waitFor(() => expect(saveNote).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Pay the bill', reminder_at: '2026-11-19T17:30:00.000Z' }),
      undefined,
    ));
  });

  it('open note edits title in place and autosaves via updateNoteContent (debounced)', async () => {
    vi.useFakeTimers();
    vi.mocked(updateNoteContent).mockResolvedValue({ data: { ...soup, title: 'Soup that works' }, error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    expect(window.location.search).toBe('?note=note-soup');
    const title = screen.getByRole('textbox', { name: 'Note title' });
    fireEvent.change(title, { target: { value: 'Soup that works' } });
    act(() => { vi.advanceTimersByTime(799); });
    expect(updateNoteContent).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup that works', body: soup.body });
    expect(screen.getByText('Saved just now')).toBeInTheDocument();
    // The list row follows the edit.
    expect(within(notesList()).getByText('Soup that works')).toBeInTheDocument();
  });

  it('empty title is not saved and asks for a title', async () => {
    vi.useFakeTimers();
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Note title' }), { target: { value: '   ' } });
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(updateNoteContent).not.toHaveBeenCalled();
    expect(screen.getByText('Add a title to save', { selector: 'span:not([role="status"])' })).toBeInTheDocument();
  });

  it('failed autosave offers Retry', async () => {
    vi.useFakeTimers();
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') }).mockResolvedValueOnce({ data: soup, error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'New body' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(screen.getByText(/Couldn.t save/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    expect(updateNoteContent).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Saved just now')).toBeInTheDocument();
  });

  it('stale autosave response does not overwrite newer text', async () => {
    vi.useFakeTimers();
    let resolveFirst!: (value: { data: Note | null; error: Error | null }) => void;
    vi.mocked(updateNoteContent)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValue({ data: { ...soup, title: 'Soup AB' }, error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    const title = screen.getByRole('textbox', { name: 'Note title' });
    fireEvent.change(title, { target: { value: 'Soup A' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    fireEvent.change(title, { target: { value: 'Soup AB' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    // Requests are sequenced: the newer save waits for the one in flight.
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    await act(async () => { resolveFirst({ data: { ...soup, title: 'Soup A' }, error: null }); });
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Soup AB');
    expect(within(notesList()).getByText('Soup AB')).toBeInTheDocument();
    expect(updateNoteContent).toHaveBeenCalledTimes(2);
    expect(updateNoteContent).toHaveBeenLastCalledWith('note-soup', { title: 'Soup AB', body: soup.body });
  });

  it('Private chip confirms then saves is_private', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: { ...soup, is_private: true }, error: null });
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Move to Private…' }));
    expect(saveNote).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Move to Private?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Private' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Soup that worked', type: 'regular', is_private: true }),
      'note-soup',
    ));
    await waitFor(() => expect(within(notesList()).queryByText('Soup that worked')).not.toBeInTheDocument());
    expect(screen.queryByRole('textbox', { name: 'Note title' })).not.toBeInTheDocument();
  });

  it('Remind me… opens the sheet in Reminder mode prefilled with the note', async () => {
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remind me…' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    expect(within(sheet).getByRole('radio', { name: 'Reminder' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sheet).getByRole('textbox', { name: 'Title' })).toHaveValue('Gift ideas');
  });

  it('marks a reminder done and lists it under Done', async () => {
    vi.mocked(setNoteStatus).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Call the dentist to rebook done' }));
    await waitFor(() => expect(setNoteStatus).toHaveBeenCalledWith('rem-dentist', 'completed'));
    const toggle = await screen.findByRole('button', { name: 'Done · 1' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Mark Call the dentist to rebook not done' })).toBeInTheDocument();
  });

  it('does not leave a newly created private note in the public list', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: note({ id: 'p', title: 'For me', is_private: true }), error: null });
    renderWorkspace([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title' }), { target: { value: 'For me' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Keep private' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ is_private: true }), undefined));
    expect(await screen.findByText(/Saved to Private/)).toBeInTheDocument();
    expect(screen.queryByText('For me')).not.toBeInTheDocument();
  });
});

describe('NotesWorkspace fix round', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/notes');
    setViewport(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    document.title = 'Notes · re;my';
    vi.mocked(updateNoteContent).mockImplementation(async (id, content) => ({ data: { ...soup, id, ...content, updated_at: '2026-11-15T09:00:00.000Z' } as Note, error: null }));
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  // F1 — unsaved text is never dropped.
  it('Remind me… saves unsaved text first and carries it into the sheet', async () => {
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Typed just now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remind me…' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup that worked', body: 'Typed just now' });
    expect(within(sheet).getByRole('textbox', { name: 'Details' })).toHaveValue('Typed just now');
  });

  it('Move to Private saves unsaved text first, then moves the newest text', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: { ...soup, title: 'Soup v2', is_private: true }, error: null });
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note title' }), { target: { value: 'Soup v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move to Private…' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Move to Private?' })).getByRole('button', { name: 'Move to Private' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ title: 'Soup v2', is_private: true }), 'note-soup'));
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup v2', body: soup.body });
    expect(vi.mocked(updateNoteContent).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(saveNote).mock.invocationCallOrder[0]);
  });

  it('Delete saves unsaved text before deleting', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Last words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this note?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith('note-soup'));
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup that worked', body: 'Last words' });
  });

  it('saves on blur without waiting for the debounce', async () => {
    vi.useFakeTimers();
    renderWorkspace();
    openSoup();
    const body = screen.getByRole('textbox', { name: 'Note body' });
    fireEvent.change(body, { target: { value: 'Blurred' } });
    await act(async () => { fireEvent.blur(body); });
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup that worked', body: 'Blurred' });
  });

  it('saves on pagehide and when the page becomes hidden', async () => {
    vi.useFakeTimers();
    renderWorkspace();
    openSoup();
    const body = screen.getByRole('textbox', { name: 'Note body' });
    fireEvent.change(body, { target: { value: 'One' } });
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(updateNoteContent).toHaveBeenLastCalledWith('note-soup', { title: 'Soup that worked', body: 'One' });
    fireEvent.change(body, { target: { value: 'Two' } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(updateNoteContent).toHaveBeenLastCalledWith('note-soup', { title: 'Soup that worked', body: 'Two' });
    expect(updateNoteContent).toHaveBeenCalledTimes(2);
  });

  it('Back saves unsaved text before closing the note', async () => {
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Before back' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to notes' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Note title' })).not.toBeInTheDocument());
    expect(updateNoteContent).toHaveBeenCalledWith('note-soup', { title: 'Soup that worked', body: 'Before back' });
  });

  // F2
  it('title and body fields keep an inset focus indicator', () => {
    renderWorkspace();
    openSoup();
    for (const name of ['Note title', 'Note body']) {
      expect(screen.getByRole('textbox', { name }).className).toContain('focus-visible:ring-inset');
    }
  });

  // F3
  it('desktop preselects the first visible note without pushing history', () => {
    setViewport(true);
    const before = window.history.length;
    renderWorkspace();
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Soup that worked');
    expect(window.history.length).toBe(before);
  });

  // L3c
  function controllableViewport(initialDesktop: boolean) {
    let desktop = initialDesktop;
    const listeners = new Set<() => void>();
    window.matchMedia = ((query: string) => ({
      get matches() { return query.includes('min-width: 1024px') ? desktop : false; },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    })) as unknown as typeof window.matchMedia;
    return (next: boolean) => { desktop = next; act(() => listeners.forEach((fn) => fn())); };
  }

  it('rotating to a phone clears the auto-opened default note and shows the list', () => {
    const resize = controllableViewport(true);
    renderWorkspace();
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Soup that worked');
    resize(false);
    expect(screen.queryByRole('textbox', { name: 'Note title' })).not.toBeInTheDocument();
    expect(document.getElementById('notes-fab')).not.toBeNull();
  });

  it('rotating to a phone keeps a note the user chose', () => {
    const resize = controllableViewport(true);
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    resize(false);
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Gift ideas');
  });

  it('rotating to a phone keeps a note deep-linked with ?note=', () => {
    const resize = controllableViewport(true);
    render(
      <ToastProvider>
        <NotesWorkspace initialNotes={[soup, gifts]} timeZone={TZ} todayKey={TODAY} initialNoteId="note-gifts" />
      </ToastProvider>,
    );
    resize(false);
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Gift ideas');
  });

  it('phone does not preselect a note', () => {
    renderWorkspace();
    expect(screen.queryByRole('textbox', { name: 'Note title' })).not.toBeInTheDocument();
  });

  // F4
  it('phone New is a floating button that hides while a note is open, and lifts the toasts', () => {
    renderWorkspace();
    const fab = screen.getAllByRole('button', { name: 'New note' }).find((button) => button.id === 'notes-fab')!;
    expect(fab.className).toContain('lg:hidden');
    expect(fab.className).toContain('fixed');
    expect(document.documentElement.style.getPropertyValue('--toast-lift')).not.toBe('');
    openSoup();
    expect(document.getElementById('notes-fab')).toBeNull();
    // The header New button exists for lg+ only.
    // Hidden through a wrapper: Button's own inline-flex would override a `hidden` class on the button itself.
    const header = document.getElementById('notes-new')!;
    expect(header.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(header.parentElement!.className).toContain('hidden lg:block');
  });

  // F5
  it('Show all switches the band to a wrapped grid from 4 reminders', () => {
    const extra = [1, 2].map((i) => note({ id: `rem-x${i}`, type: 'reminder', title: `Extra ${i}`, reminder_at: `2026-11-2${i}T05:00:00.000Z` }));
    renderWorkspace([soup, dentist, fern, ...extra]);
    const toggle = screen.getByRole('button', { name: 'Show all' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: 'Reminders' })).toHaveAttribute('data-layout', 'grid');
  });

  it('no Show all toggle with fewer than 4 reminders', () => {
    renderWorkspace();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument();
  });

  // F6
  it('small list text uses the secondary foreground for contrast', () => {
    renderWorkspace();
    const row = within(notesList()).getAllByRole('listitem')[0];
    expect(within(row).getByText(/Leek, potato/).className).toContain('text-[var(--secondary-foreground)]');
  });

  // F8
  it('Remind me sheet deletes with the original type in its copy', async () => {
    renderWorkspace();
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remind me…' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog', { name: 'Delete this note?' })).toBeInTheDocument();
  });

  // A2
  it('announces Saved once, keeps Saving visual-only, shows Saved at HH:MM later', async () => {
    vi.useFakeTimers();
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'x' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(screen.getByTestId('note-save-announcer')).toHaveTextContent('Saved');
    expect(screen.getByText('Saved just now').closest('[aria-hidden="true"]')).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText(/^Saved at \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it('autosave errors are in an alert region', async () => {
    vi.useFakeTimers();
    vi.mocked(updateNoteContent).mockResolvedValue({ data: null, error: new Error('down') });
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'x' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn.t save/);
  });

  // A3
  it('opening a note on phone focuses the back control', () => {
    renderWorkspace();
    openSoup();
    expect(screen.getByRole('button', { name: 'Back to notes' })).toHaveFocus();
  });

  it('after deleting, focus moves to the next row', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    openSoup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this note?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(notesList()).getByRole('button', { name: /Gift ideas/ })).toHaveFocus());
  });

  it('after marking a reminder done, focus moves to the next tile', async () => {
    vi.mocked(setNoteStatus).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Call the dentist to rebook done' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mark Water the fern done' })).toHaveFocus());
  });

  it('sheet returns focus to New when its opener is gone', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /Edit reminder: Call the dentist/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit reminder' })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this reminder?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(document.getElementById('notes-fab')).toHaveFocus());
  });

  it('browser Back closes the note and focuses its row', async () => {
    renderWorkspace();
    openSoup();
    await act(async () => {
      window.history.replaceState(null, '', '/notes');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByRole('textbox', { name: 'Note title' })).not.toBeInTheDocument();
    await waitFor(() => expect(within(notesList()).getByRole('button', { name: /Soup that worked/ })).toHaveFocus());
  });

  // A4
  it('Note|Reminder is a radiogroup with arrow keys', () => {
    renderWorkspace([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    const group = within(sheet).getByRole('radiogroup', { name: 'Type' });
    const noteRadio = within(group).getByRole('radio', { name: 'Note' });
    expect(noteRadio).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(noteRadio, { key: 'ArrowRight' });
    const reminder = within(group).getByRole('radio', { name: 'Reminder' });
    expect(reminder).toHaveAttribute('aria-checked', 'true');
    expect(reminder).toHaveFocus();
    expect(within(sheet).getByRole('group', { name: 'When' })).toBeInTheDocument();
  });

  // A5
  it('a selected chip keeps a primary border, not colour fill alone', async () => {
    vi.mocked(setNotePinned).mockResolvedValue({ error: null });
    renderWorkspace();
    openSoup();
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pin' }).className).toContain('border-[var(--primary)]'));
  });

  // A6
  it('announces the result count when searching', () => {
    renderWorkspace();
    const region = screen.getByRole('region', { name: 'Your notes' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search notes' }), { target: { value: 'miso' } });
    expect(within(region).getByRole('status')).toHaveTextContent('1 note');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search notes' }), { target: { value: 'zzz' } });
    expect(within(region).getByRole('status')).toHaveTextContent('No notes match');
  });

  // A7
  it('sheet title is required and explains a disabled Save', () => {
    renderWorkspace([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    expect(within(sheet).getByRole('textbox', { name: 'Title' })).toBeRequired();
    expect(within(sheet).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(sheet).getByText('Add a title to save.')).toBeInTheDocument();
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title' }), { target: { value: 'Hi' } });
    expect(within(sheet).queryByText('Add a title to save.')).not.toBeInTheDocument();
  });

  // A8
  it('focus cannot leave the open sheet', () => {
    renderWorkspace();
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    act(() => { screen.getByRole('searchbox', { name: 'Search notes' }).focus(); });
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
  });

  // A9
  it('minor a11y: back label, document title, enterkeyhint, check first, aria-controls', () => {
    vi.mocked(setNoteStatus).mockResolvedValue({ error: null });
    const done = note({ id: 'rem-done', type: 'reminder', title: 'Old one', reminder_at: '2026-11-10T03:00:00.000Z', is_completed: true });
    const { unmount } = renderWorkspace([soup, gifts, dentist, fern, done]);
    const tile = screen.getAllByRole('listitem').find((li) => li.textContent?.includes('Call the dentist'))!;
    expect(within(tile).getAllByRole('button')[0]).toHaveAccessibleName('Mark Call the dentist to rebook done');
    const doneToggle = screen.getByRole('button', { name: 'Done · 1' });
    expect(doneToggle).not.toHaveAttribute('aria-controls');
    fireEvent.click(doneToggle);
    expect(document.getElementById(doneToggle.getAttribute('aria-controls')!)).not.toBeNull();
    openSoup();
    expect(screen.getByRole('button', { name: 'Back to notes' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveAttribute('enterkeyhint', 'next');
    expect(document.title).toBe('Soup that worked · Notes');
    unmount();
    expect(document.title).toBe('Notes · re;my');
  });
});

describe('NotesWorkspace delta fix wave', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/notes');
    setViewport(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    document.body.style.overflow = '';
    vi.mocked(updateNoteContent).mockImplementation(async (id, content) => ({ data: { ...soup, id, ...content, updated_at: '2026-11-15T09:00:00.000Z' } as Note, error: null }));
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.style.overflow = '';
  });

  // C1
  it('deleting from the sheet releases the page scroll lock', async () => {
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /Edit reminder: Call the dentist/ }));
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit reminder' })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this reminder?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Passive effect cleanups (which release the lock) can run after the DOM removal under load.
    await waitFor(() => expect(document.body.style.overflow).toBe(''));
  });

  // I1
  it('desktop: unpinning the default note keeps it open', async () => {
    setViewport(true);
    vi.mocked(setNotePinned).mockResolvedValue({ error: null });
    renderWorkspace([soup, { ...gifts, is_pinned: true }]);
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Gift ideas');
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(within(notesList()).getAllByRole('listitem')[0]).toHaveTextContent('Soup that worked'));
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Gift ideas');
  });

  it('desktop: editing the default note out of an active search keeps it open and focused', () => {
    setViewport(true);
    renderWorkspace();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search notes' }), { target: { value: 'Soup' } });
    const title = screen.getByRole('textbox', { name: 'Note title' });
    expect(title).toHaveValue('Soup that worked');
    act(() => { title.focus(); });
    fireEvent.change(title, { target: { value: 'Stew that worked' } });
    const after = screen.getByRole('textbox', { name: 'Note title' });
    expect(after).toHaveValue('Stew that worked');
    expect(after).toHaveFocus();
  });

  // I2
  it('a failed save when leaving a note warns and resends the text on reopen', async () => {
    setViewport(true);
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') });
    renderWorkspace();
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Soup that worked');
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Unsaved words' } });
    // Switch notes: the leave flush fails.
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    await waitFor(() => expect(updateNoteContent).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Couldn't save your last changes")).toBeInTheDocument();
    // Reopen: the text is still there and still unsaved, so the next flush sends it.
    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    const body = screen.getByRole('textbox', { name: 'Note body' });
    expect(body).toHaveValue('Unsaved words');
    await act(async () => { fireEvent.blur(body); });
    await waitFor(() => expect(updateNoteContent).toHaveBeenCalledTimes(2));
    expect(updateNoteContent).toHaveBeenLastCalledWith('note-soup', { title: 'Soup that worked', body: 'Unsaved words' });
  });

  // M1
  it('a sheet save of the open note is not overwritten by the note view leaving', async () => {
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') });
    vi.mocked(saveNote).mockImplementation(async (input, id) => ({ data: note({ ...soup, ...input, id, updated_at: '2026-11-15T10:00:00.000Z' }), error: null }));
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remind me…' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Note' }));
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Details' }), { target: { value: 'Sheet text' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note body' })).toHaveValue('Sheet text'));
    await act(async () => { await Promise.resolve(); });
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Couldn't save your last changes")).not.toBeInTheDocument();
  });

  it('deleting a note with unsaved text does not try to save it afterwards', async () => {
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') });
    vi.mocked(deleteNote).mockResolvedValue({ error: null });
    renderWorkspace();
    openSoup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Doomed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this note?' })).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Note deleted.')).toBeInTheDocument();
    await act(async () => { await Promise.resolve(); });
    expect(updateNoteContent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Couldn't save your last changes")).not.toBeInTheDocument();
  });
});

describe('NotesWorkspace failed and stale saves', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/notes');
    setViewport(true);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.mocked(updateNoteContent).mockImplementation(async (id, content) => ({ data: { ...soup, id, ...content, updated_at: '2026-11-15T09:00:00.000Z' } as Note, error: null }));
  });

  it('keeps the new body of a note with an emptied title when the save fails and notes are switched', async () => {
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') });
    renderWorkspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note title' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Unsaved words' } });
    fireEvent.click(within(notesList()).getByRole('button', { name: /Gift ideas/ }));
    expect(await screen.findByText("Couldn't save your last changes")).toBeInTheDocument();

    fireEvent.click(within(notesList()).getByRole('button', { name: /Soup that worked/ }));
    const body = screen.getByRole('textbox', { name: 'Note body' });
    expect(body).toHaveValue('Unsaved words');
    await act(async () => { fireEvent.blur(body); });
    await waitFor(() => expect(updateNoteContent).toHaveBeenCalledTimes(2));
    expect(updateNoteContent).toHaveBeenLastCalledWith('note-soup', { title: 'Soup that worked', body: 'Unsaved words' });
  });

  it('coming back before the last save landed shows that text, and later typing builds on it', async () => {
    const list = note({ id: 'note-left-running', title: 'Packing list', body: 'Socks' });
    let land!: () => void;
    vi.mocked(updateNoteContent).mockImplementationOnce((id, content) => new Promise((resolve) => {
      land = () => resolve({ data: { ...list, id, ...content } as Note, error: null });
    }));
    const { unmount } = renderWorkspace([list]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Socks, passport' } });
    unmount();

    renderWorkspace([list]);
    const body = screen.getByRole('textbox', { name: 'Note body' });
    expect(body).toHaveValue('Socks, passport');
    fireEvent.change(body, { target: { value: 'Socks, passport, charger' } });
    await act(async () => { land(); });
    await act(async () => { fireEvent.blur(body); });
    expect(vi.mocked(updateNoteContent).mock.calls.map(([, content]) => content.body)).toEqual(['Socks, passport', 'Socks, passport, charger']);
  });

  it('text whose last save failed is still there on the next visit, and forgotten once saved', async () => {
    const list = note({ id: 'note-left-failed', title: 'Shopping', body: 'Milk' });
    vi.mocked(updateNoteContent).mockResolvedValueOnce({ data: null, error: new Error('down') });
    const first = renderWorkspace([list]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Milk, eggs' } });
    await act(async () => { first.unmount(); });

    const second = renderWorkspace([list]);
    expect(screen.getByRole('textbox', { name: 'Note body' })).toHaveValue('Milk, eggs');
    await act(async () => { second.unmount(); });
    expect(updateNoteContent).toHaveBeenCalledTimes(2);

    renderWorkspace([{ ...list, body: 'Milk, eggs and bread' }]);
    expect(screen.getByRole('textbox', { name: 'Note body' })).toHaveValue('Milk, eggs and bread');
  });

  it('the sheet leaves privacy alone unless it was changed there', async () => {
    vi.mocked(saveNote).mockResolvedValue({ data: fern, error: null });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /Edit reminder: Water the fern/ }));
    const sheet = screen.getByRole('dialog', { name: 'Edit reminder' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveNote).mock.calls[0][0]).not.toHaveProperty('is_private');
  });

  it('a rejected sheet save shows the error, keeps the text and can be retried', async () => {
    vi.mocked(saveNote).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: note({ id: 'new', title: 'Keep me' }), error: null });
    renderWorkspace();
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    const sheet = screen.getByRole('dialog', { name: 'New note' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title' }), { target: { value: 'Keep me' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent("Couldn't save. Please try again.");
    expect(within(sheet).getByRole('textbox', { name: 'Title' })).toHaveValue('Keep me');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a rejected Move to Private frees the dialog and says so', async () => {
    vi.mocked(saveNote).mockRejectedValueOnce(new Error('offline'));
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Move to Private…' }));
    const dialog = screen.getByRole('dialog', { name: 'Move to Private?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Private' }));
    expect(await screen.findByText("Couldn't move this note to Private. Please try again.")).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Move to Private' })).toBeEnabled());
  });
});
