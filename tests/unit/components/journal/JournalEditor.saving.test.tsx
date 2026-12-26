import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalEditor } from '@/components/journal/JournalEditor';
import { ToastProvider } from '@/components/ui/Toast';
import { addAttachment, deleteJournalEntry, removeAttachment, upsertJournalEntry } from '@/actions/journal';
import type { JournalAttachment, JournalEntry } from '@/types/database';
import type { AttachmentGrid } from '@/components/journal/AttachmentGrid';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
const grid = vi.hoisted(() => ({ props: null as unknown }));

vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('next/dynamic', () => ({
  default: () => ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <textarea aria-label="Journal writing" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock('@/actions/journal', () => ({
  upsertJournalEntry: vi.fn(),
  deleteJournalEntry: vi.fn(),
  addAttachment: vi.fn(),
  removeAttachment: vi.fn(),
}));
vi.mock('@/actions/journal-templates', () => ({ createJournalTemplate: vi.fn() }));
vi.mock('@/components/journal/AttachmentGrid', () => ({
  AttachmentGrid: (props: unknown) => { grid.props = props; return null; },
}));

const USER = 'user-1';
// Drafts are remembered per date, so every test writes on its own day.
let day = 0;
let date = '';

const entryRow = (content: string | null, isPrivate = false): JournalEntry => ({
  id: `entry-${date}`, user_id: USER, entry_date: date, content_markdown: content, is_private: isPrivate,
  created_at: '2026-07-01T00:00:00.000Z', updated_at: '2026-07-01T00:00:00.000Z',
});
const attachmentRow = (url: string): JournalAttachment => ({
  id: `row-${url}`, entry_id: `entry-${date}`, type: 'image', url, caption: null, position: 0, created_at: '2026-07-01T00:00:00.000Z',
});
const image = (path: string) => ({ path, original_filename: 'a.jpg', entry_date: date, mime_type: 'image/webp', file_size_bytes: 10 });

const editor = (initialEntry: JournalEntry | null) => (
  <JournalEditor userId={USER} date={date} initialEntry={initialEntry} />
);
/** The provider outlives the editor, as it does in the app when another page opens. */
const open = (initialEntry: JournalEntry | null) => {
  const view = render(<ToastProvider>{editor(initialEntry)}</ToastProvider>);
  return {
    leave: () => view.rerender(<ToastProvider><p>Another page</p></ToastProvider>),
    comeBack: (entry: JournalEntry | null) => view.rerender(<ToastProvider>{editor(entry)}</ToastProvider>),
  };
};
const gridProps = () => grid.props as Parameters<typeof AttachmentGrid>[0];
const text = () => screen.getByLabelText<HTMLTextAreaElement>('Journal writing');
const type = (value: string) => fireEvent.change(text(), { target: { value } });
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const privateBox = () => screen.getByRole('checkbox', { name: /Private entry/ });

type SaveResult = Awaited<ReturnType<typeof upsertJournalEntry>>;
function deferSave() {
  let finish!: (result: SaveResult) => void;
  vi.mocked(upsertJournalEntry).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  return (result: SaveResult) => act(async () => { finish(result); await vi.advanceTimersByTimeAsync(0); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  day += 1;
  date = `2026-07-${String(day).padStart(2, '0')}`;
  // Behaves like the row: privacy only changes when it is sent.
  let rowPrivate = false;
  vi.mocked(upsertJournalEntry).mockImplementation(async (_user, _date, content, isPrivate) => {
    rowPrivate = isPrivate ?? rowPrivate;
    return { data: { ...entryRow(content, rowPrivate), is_private: rowPrivate }, error: null };
  });
  vi.mocked(deleteJournalEntry).mockResolvedValue({ error: null });
  vi.mocked(removeAttachment).mockResolvedValue({ error: null });
  vi.mocked(addAttachment).mockImplementation(async (_entry, _type, url) => ({ data: attachmentRow(url), error: null }));
});

afterEach(() => { vi.useRealTimers(); });

describe('JournalEditor saving', () => {
  it('saves what was typed when the editor closes before the autosave delay', async () => {
    const page = open(entryRow('Morning'));
    type('Morning walk');
    page.leave();
    await settle();
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, 'Morning walk');
  });

  it('writes nothing when an unchanged entry is opened and closed', async () => {
    const view = render(<StrictMode><ToastProvider>{editor(entryRow(''))}</ToastProvider></StrictMode>);
    await settle(6000);
    view.unmount();
    await settle(6000);
    expect(upsertJournalEntry).not.toHaveBeenCalled();
    expect(deleteJournalEntry).not.toHaveBeenCalled();
  });

  it('saves when the page is hidden', async () => {
    open(null);
    type('On the train');
    fireEvent(window, new Event('pagehide'));
    await settle();
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, 'On the train');
  });

  it('saves text typed during a running save before Done leaves', async () => {
    open(null);
    const finishFirst = deferSave();
    type('A');
    await settle(5000);
    type('AB');
    await finishFirst({ data: entryRow('A'), error: null });
    expect(screen.getByText('(Unsaved changes)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await settle();
    expect(upsertJournalEntry).toHaveBeenLastCalledWith(USER, date, 'AB');
    expect(navigation.push).toHaveBeenCalledWith(`/journal/${date}`);
  });

  it('never runs two saves at once', async () => {
    open(null);
    const finishFirst = deferSave();
    type('A');
    await settle(5000);
    type('AB');
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledTimes(1);
    await finishFirst({ data: entryRow('A'), error: null });
    expect(vi.mocked(upsertJournalEntry).mock.calls.map((call) => call[2])).toEqual(['A', 'AB']);
    expect(screen.queryByText('(Unsaved changes)')).toBeNull();
  });

  it('saves as private when the box is ticked right after typing', async () => {
    open(entryRow('Public'));
    type('Secret');
    fireEvent.click(privateBox());
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, 'Secret', true);
  });

  it('saves a privacy change on its own, also when it is ticked during a save', async () => {
    open(entryRow('Public'));
    const finishFirst = deferSave();
    type('Secret');
    await settle(5000);
    fireEvent.click(privateBox());
    await finishFirst({ data: entryRow('Secret'), error: null });
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenLastCalledWith(USER, date, 'Secret', true);
    expect(privateBox()).toBeChecked();
  });

  it('leaves privacy alone when it was not changed, and shows what the row holds', async () => {
    open(entryRow('Old copy'));
    vi.mocked(upsertJournalEntry).mockResolvedValueOnce({ data: { ...entryRow('Old copy!'), is_private: true }, error: null });
    type('Old copy!');
    await settle(5000);
    expect(vi.mocked(upsertJournalEntry).mock.calls[0]).toEqual([USER, date, 'Old copy!']);
    expect(privateBox()).toBeChecked();
    type('Old copy!!');
    await settle(5000);
    expect(vi.mocked(upsertJournalEntry).mock.calls[1]).toEqual([USER, date, 'Old copy!!', true]);
  });

  it('keeps text private when its row was deleted behind its back', async () => {
    open({ ...entryRow('Secret'), is_private: true });
    vi.mocked(deleteJournalEntry).mockRejectedValueOnce(new Error('answer lost'));
    type('');
    await settle(5000);
    type('Secret again');
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, 'Secret again', true);
  });

  it('sends privacy again after a save that may or may not have landed', async () => {
    open({ ...entryRow('Secret'), is_private: true });
    vi.mocked(upsertJournalEntry).mockRejectedValueOnce(new Error('connection lost'));
    fireEvent.click(privateBox());
    await settle(5000);
    fireEvent.click(privateBox());
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenLastCalledWith(USER, date, 'Secret', true);
  });

  it('keeps the entry when an image is added after the text is cleared', async () => {
    open(entryRow('Text'));
    type('');
    act(() => gridProps().onAttachmentsChange([attachmentRow('user-1/a.webp')]));
    await settle(5000);
    expect(deleteJournalEntry).not.toHaveBeenCalled();
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, null);
  });

  it('keeps the entry while an image is still uploading', async () => {
    open(entryRow('Text'));
    type('');
    act(() => gridProps().onUploadingChange?.(true));
    await settle(5000);
    expect(deleteJournalEntry).not.toHaveBeenCalled();
  });

  it('removes an entry whose text was cleared, and keeps privacy for text typed after that', async () => {
    open({ ...entryRow('Text'), is_private: true });
    type('');
    await settle(5000);
    expect(deleteJournalEntry).toHaveBeenCalledExactlyOnceWith(`entry-${date}`);
    type('Again');
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, 'Again', true);
  });

  it('attaches an image whose upload finishes after leaving', async () => {
    const page = open(null);
    act(() => gridProps().onUploadingChange?.(true));
    page.leave();
    await settle();
    gridProps().onPendingUploadsChange?.([image('user-1/a.webp')]);
    gridProps().onUploadingChange?.(false);
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledExactlyOnceWith(USER, date, null);
    expect(addAttachment).toHaveBeenCalledExactlyOnceWith(`entry-${date}`, 'image', 'user-1/a.webp', undefined, image('user-1/a.webp'));
  });

  it('removes the row of a pending image that was deleted while it was being attached', async () => {
    open(entryRow('Text'));
    let finish!: () => void;
    vi.mocked(addAttachment).mockImplementationOnce((_entry, _type, url) => new Promise((resolve) => {
      finish = () => resolve({ data: attachmentRow(url), error: null });
    }));
    act(() => gridProps().onPendingUploadsChange?.([image('user-1/a.webp')]));
    await settle(5000);
    act(() => gridProps().onPendingUploadsChange?.([]));
    finish();
    await settle();
    expect(removeAttachment).toHaveBeenCalledExactlyOnceWith('row-user-1/a.webp');
    expect(gridProps().attachments).toEqual([]);
  });

  it('keeps the draft of a failed save for the next visit and tries again', async () => {
    const page = open(entryRow('Saved'));
    vi.mocked(upsertJournalEntry).mockResolvedValueOnce({ data: null, error: new Error('offline') });
    type('Saved, and more');
    page.leave();
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be saved.*Open that day again/);

    page.comeBack(entryRow('Saved'));
    expect(text()).toHaveValue('Saved, and more');
    expect(screen.getByText('(Unsaved changes)')).toBeInTheDocument();
    await settle(5000);
    expect(upsertJournalEntry).toHaveBeenCalledTimes(2);
    expect(upsertJournalEntry).toHaveBeenLastCalledWith(USER, date, 'Saved, and more');
    expect(screen.queryByText('(Unsaved changes)')).toBeNull();
  });

  it('returns to the newest text while the save made on leaving is still running', async () => {
    const page = open(entryRow('Old'));
    const finishFirst = deferSave();
    type('New');
    page.leave();
    page.comeBack(entryRow('Old'));
    expect(text()).toHaveValue('New');
    type('Newer');
    await finishFirst({ data: entryRow('New'), error: null });
    await settle(5000);
    expect(vi.mocked(upsertJournalEntry).mock.calls.map((call) => call[2])).toEqual(['New', 'Newer']);
    expect(text()).toHaveValue('Newer');
  });

  it('forgets the draft once it is saved, so a later visit shows the entry from the server', async () => {
    const page = open(entryRow('Old'));
    type('New');
    page.leave();
    await settle(11_000);
    page.comeBack(entryRow('Edited on the phone'));
    expect(text()).toHaveValue('Edited on the phone');
  });
});
