import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TaskImportModal } from '@/components/tasks/TaskImportModal';

function show() {
  const onImport = vi.fn();
  render(<TaskImportModal isOpen pending={false} existingNames={[]} onClose={vi.fn()} onImport={onImport} />);
  return onImport;
}

describe('TaskImportModal', () => {
  it('does not advertise an effort format', () => {
    show();
    const tasks = screen.getByLabelText('Tasks');
    expect(tasks.getAttribute('placeholder')).not.toMatch(/\|/);
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByRole('option', { name: 'Plain text, one per line' })).toBeInTheDocument();
    expect(screen.queryByText(/1–5/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Spreadsheet (CSV)' }));
    expect(tasks.getAttribute('placeholder')).not.toMatch(/effort/i);
    expect(tasks.getAttribute('placeholder')).toMatch(/^name\n/);
  });

  it('reads the app\'s own text export line by line, commas included', async () => {
    const onImport = show();
    const text = 'Buy milk, eggs\nCall Bob, Ann';
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([text], 'remy-tasks (1).txt')] } });
    await waitFor(() => expect(screen.getByLabelText('Tasks')).toHaveValue(text));
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 2' }));
    expect(onImport).toHaveBeenCalledWith([expect.objectContaining({ name: 'Buy milk, eggs' }), expect.objectContaining({ name: 'Call Bob, Ann' })]);
  });

  it('still reads an old plain-text line with "| 3" as just the name', () => {
    const onImport = show();
    fireEvent.change(screen.getByLabelText('Tasks'), { target: { value: 'Buy milk | 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));
    expect(onImport).toHaveBeenCalledWith([expect.objectContaining({ name: 'Buy milk' })]);
  });
});
