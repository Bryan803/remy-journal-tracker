import { revalidatePath } from 'next/cache';

/**
 * Route files whose server data each kind of change feeds. Dynamic segments refresh every matching page.
 * Called from server actions, so the current page re-renders in the action response and the client cache
 * drops its copies of the others.
 */
export const VIEW_PATHS = {
  habitResults: ['/', '/habits', '/habits/[id]', '/stats', '/planner', '/day/[date]'],
  tasks: ['/', '/tasks', '/tasks/history', '/planner', '/stats', '/day/[date]'],
  journal: ['/', '/journal', '/journal/[date]', '/journal/[date]/edit', '/stats', '/planner', '/day/[date]', '/private'],
  journalTemplates: ['/settings/journal-templates', '/journal/[date]/edit'],
  notes: ['/', '/notes', '/planner', '/day/[date]', '/private'],
  quotes: ['/', '/settings/quotes'],
} as const;

export type ViewKind = keyof typeof VIEW_PATHS;

export function revalidateViews(kind: ViewKind) {
  for (const path of VIEW_PATHS[kind]) {
    if (path.includes('[')) revalidatePath(path, 'page');
    else revalidatePath(path);
  }
}

/** Habit definitions, categories, privacy and imports feed nearly every screen: refresh the whole app. */
export function revalidateApp() {
  revalidatePath('/', 'layout');
}
