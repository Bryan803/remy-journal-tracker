'use client';

import { ActionMenu } from '@/components/ui/ActionMenu';
import type { TaskListFormat } from '@/lib/tasks/io';

/** The one overflow menu in the Tasks header: import, export and history. */
export function TasksMenu({ onImport, onExport, canExport }: { onImport: () => void; onExport: (format: TaskListFormat) => void; canExport: boolean }) {
  return (
    <ActionMenu label="More task actions" items={[
      { label: 'Import', onSelect: onImport },
      { label: 'Export as text (.txt)', onSelect: () => onExport('txt'), disabled: !canExport },
      { label: 'Export as Markdown (.md)', onSelect: () => onExport('md'), disabled: !canExport },
      { label: 'Export as spreadsheet (.csv)', onSelect: () => onExport('csv'), disabled: !canExport },
      { label: 'History', href: '/tasks/history' },
    ]} />
  );
}
