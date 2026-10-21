/**
 * Shared character limits for free-text name/title/label fields. Used at the form `maxLength`
 * (client hint) AND the server-action validation (the real trust boundary). Keep both in sync by
 * importing from here — never hard-code a second copy.
 */
export const HABIT_NAME_MAX = 80;
export const HABIT_DESCRIPTION_MAX = 200;
export const TASK_NAME_MAX = 80;
export const CATEGORY_NAME_MAX = 60;
export const TRACKER_LABEL_MAX = 80; // positive/negative labels and tracker unit
