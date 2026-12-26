import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import FullBackup from '@/components/settings/FullBackup';
import { stringifyBackup, type Backup } from '@/lib/backup/schema';

const actions = vi.hoisted(() => ({ buildBackup: vi.fn(), importBackupChunk: vi.fn(), removeReplacedBackupRows: vi.fn() }));
vi.mock('@/actions/backup', () => actions);
const id = '00000000-0000-4000-8000-000000000002';
const row = { id, title: 'My note', body: 'Hello', type: 'regular' };
const backup: Backup = { version: 1, app: 're;my', exported_at: '2026-09-30T00:00:00Z', sections: { notes: { notes: [row] } } };
beforeEach(() => {
  vi.clearAllMocks();
  actions.buildBackup.mockResolvedValue({ data: stringifyBackup(backup), error: null });
  actions.importBackupChunk.mockResolvedValue({ imported: 1, skipped: 0, error: null });
  actions.removeReplacedBackupRows.mockResolvedValue({ removed: 1, error: null });
  URL.createObjectURL = vi.fn(() => 'blob:backup'); URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
async function upload(data = stringifyBackup(backup)) {
  const file = new File([data], 'backup.yaml'); Object.defineProperty(file, 'text', { value: async () => data });
  await act(async () => { fireEvent.change(screen.getByLabelText('Choose YAML backup'), { target: { files: [file] } }); });
}
it('disables private export while locked and previews Merge counts', async () => {
  render(<FullBackup privateUnlocked={false} />);
  expect(screen.getByLabelText('Include private items')).toBeDisabled();
  await upload(); await screen.findByText('notes · 1 rows');
  fireEvent.click(screen.getByRole('button', { name: 'Import selected sections' }));
  await screen.findByText('notes: 1 imported, 0 existing IDs skipped.');
  expect(actions.importBackupChunk).toHaveBeenCalledWith(expect.objectContaining({ section: 'notes', mode: 'merge', rows: [row] }));
  expect(actions.buildBackup).not.toHaveBeenCalled();
});
it('requires Replace confirmation and downloads a backup before writing', async () => {
  render(<FullBackup privateUnlocked />); await upload(); await screen.findByText('notes · 1 rows');
  fireEvent.click(screen.getByRole('combobox', { name: 'notes import mode' }));
  fireEvent.click(screen.getByRole('option', { name: 'Replace' }));
  expect(screen.getByRole('button', { name: 'Import selected sections' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Confirm Replace notes'), { target: { value: 'notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import selected sections' }));
  await screen.findByText('Import complete. Reload other pages to see your restored data.');
  expect(actions.buildBackup).toHaveBeenCalledWith(expect.objectContaining({ includePrivate: true }));
  expect(actions.buildBackup.mock.invocationCallOrder[0]).toBeLessThan(actions.importBackupChunk.mock.invocationCallOrder[0]);
  expect(URL.createObjectURL).toHaveBeenCalled();
});
it('never runs replacement cleanup after a failed chunk', async () => {
  actions.importBackupChunk.mockResolvedValue({ imported: 0, skipped: 0, error: 'Database unavailable' });
  render(<FullBackup privateUnlocked={false} />); await upload(); await screen.findByText('notes · 1 rows');
  fireEvent.click(screen.getByRole('combobox', { name: 'notes import mode' }));
  fireEvent.click(screen.getByRole('option', { name: 'Replace' }));
  fireEvent.change(screen.getByLabelText('Confirm Replace notes'), { target: { value: 'notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import selected sections' }));
  await screen.findByText(/Replacement cleanup skipped/);
  expect(actions.removeReplacedBackupRows).not.toHaveBeenCalled();
});
it('reports malformed YAML before enabling import', async () => {
  render(<FullBackup privateUnlocked={false} />); await upload('app: bad\nversion: 1\nexported_at: today\nsections: {}');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Line 1, app'));
  expect(screen.queryByRole('button', { name: 'Import selected sections' })).not.toBeInTheDocument();
});

const seeded = '00000000-0000-4000-8000-000000000009';
const category = { id, name: 'Health', color: '#fff' };
const categoryFile = stringifyBackup({ ...backup, sections: { categories: { categories: [category] } } });
const oddHabit = `  habits:\n    habits:\n      - id: ${seeded}\n        name: Odd\n        type: yes_no\n        schedule_type: specific_days\n        schedule_config:\n          days: 42\n`;
it.each(['Merge', 'Replace'])('%s writes onto an existing row with the same name and another id', async (mode) => {
  const current = stringifyBackup({ ...backup, sections: { categories: { categories: [{ ...category, id: seeded }] } } });
  actions.buildBackup.mockResolvedValue({ data: current + oddHabit, error: null });
  render(<FullBackup privateUnlocked={false} />); await upload(categoryFile); await screen.findByText('categories · 1 rows');
  if (mode === 'Replace') {
    fireEvent.click(screen.getByRole('combobox', { name: 'categories import mode' }));
    fireEvent.click(screen.getByRole('option', { name: 'Replace' }));
    fireEvent.change(screen.getByLabelText('Confirm Replace categories'), { target: { value: 'categories' } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Import selected sections' }));
  await screen.findByText('Import complete. Reload other pages to see your restored data.');
  expect(actions.importBackupChunk).toHaveBeenCalledWith(expect.objectContaining({ rows: [{ ...category, id: seeded }] }));
  expect(actions.removeReplacedBackupRows).not.toHaveBeenCalled();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(mode === 'Replace' ? 1 : 0);
});
it('writes nothing when a Replace needs two names that have swapped rows since', async () => {
  const named = (first: string, second: string) => stringifyBackup({ ...backup, sections: { categories: { categories: [{ ...category, name: first }, { ...category, id: seeded, name: second }] } } });
  actions.buildBackup.mockResolvedValue({ data: named('Life', 'Work'), error: null });
  render(<FullBackup privateUnlocked={false} />); await upload(named('Work', 'Life')); await screen.findByText('categories · 2 rows');
  fireEvent.click(screen.getByRole('combobox', { name: 'categories import mode' }));
  fireEvent.click(screen.getByRole('option', { name: 'Replace' }));
  fireEvent.change(screen.getByLabelText('Confirm Replace categories'), { target: { value: 'categories' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import selected sections' }));
  await screen.findByText(/“Work” now belongs to another row.*nothing was imported/);
  expect(actions.importBackupChunk).not.toHaveBeenCalled();
});
