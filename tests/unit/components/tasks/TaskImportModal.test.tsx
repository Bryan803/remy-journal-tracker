import { fireEvent, render, screen } from '@testing-library/react';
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

  it('still reads an old plain-text line with "| 3" as just the name', () => {
    const onImport = show();
    fireEvent.change(screen.getByLabelText('Tasks'), { target: { value: 'Buy milk | 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));
    expect(onImport).toHaveBeenCalledWith([expect.objectContaining({ name: 'Buy milk' })]);
  });
});
