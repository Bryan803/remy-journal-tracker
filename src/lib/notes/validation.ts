import type { NoteType } from '@/types/database';

export const NOTE_TITLE_MAX = 200;
export const NOTE_BODY_MAX = 20000;

export interface NoteInput {
  title: string;
  body: string;
  type: NoteType;
  reminder_at?: string | null;
  is_pinned?: boolean;
  is_private?: boolean;
}

export interface NoteValues {
  title: string;
  body: string;
  type: NoteType;
  reminder_at: string | null;
  is_pinned: boolean;
  is_private: boolean;
}

export type NoteValidation =
  | { ok: true; value: NoteValues }
  | { ok: false; message: string };

function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Date.parse(value));
}

export interface NoteContentInput {
  title?: string;
  body?: string;
}

export type NoteContentValidation =
  | { ok: true; value: { title?: string; body?: string } }
  | { ok: false; message: string };

/** Partial title/body update (in-place editing). Same limits as validateNoteInput; unknown keys are dropped. */
export function validateNoteContent(input: NoteContentInput): NoteContentValidation {
  const value: { title?: string; body?: string } = {};
  if (input.title !== undefined) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) return { ok: false, message: 'Title is required.' };
    if (title.length > NOTE_TITLE_MAX) {
      return { ok: false, message: `Title must be ${NOTE_TITLE_MAX} characters or fewer.` };
    }
    value.title = title;
  }
  if (input.body !== undefined) {
    if (typeof input.body !== 'string') return { ok: false, message: 'Body must be text.' };
    if (input.body.length > NOTE_BODY_MAX) {
      return { ok: false, message: `Body must be ${NOTE_BODY_MAX} characters or fewer.` };
    }
    value.body = input.body;
  }
  if (value.title === undefined && value.body === undefined) {
    return { ok: false, message: 'Nothing to save.' };
  }
  return { ok: true, value };
}

export function validateNoteInput(input: NoteInput): NoteValidation {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) return { ok: false, message: 'Title is required.' };
  if (title.length > NOTE_TITLE_MAX) {
    return { ok: false, message: `Title must be ${NOTE_TITLE_MAX} characters or fewer.` };
  }

  const body = typeof input.body === 'string' ? input.body : '';
  if (body.length > NOTE_BODY_MAX) {
    return { ok: false, message: `Body must be ${NOTE_BODY_MAX} characters or fewer.` };
  }

  if (input.type !== 'regular' && input.type !== 'reminder') {
    return { ok: false, message: 'Choose a valid note type.' };
  }

  let reminderAt: string | null = null;
  if (input.type === 'reminder') {
    if (!isValidTimestamp(input.reminder_at)) {
      return { ok: false, message: 'Choose a valid reminder time.' };
    }
    reminderAt = input.reminder_at;
  }

  return {
    ok: true,
    value: {
      title,
      body,
      type: input.type,
      reminder_at: reminderAt,
      is_pinned: input.is_pinned === true,
      is_private: input.is_private === true,
    },
  };
}
