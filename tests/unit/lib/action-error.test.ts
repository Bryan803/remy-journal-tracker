import { expect, it } from 'vitest';
import { actionError } from '@/lib/action-error';

it.each([['a text', 'These dates overlap.'], ['a caught error', new Error('These dates overlap.')]])(
  'keeps the text of %s in a plain object, which production React sends unchanged',
  (_name, cause) => {
    const error = actionError(cause);
    expect(error).toEqual({ name: 'Error', message: 'These dates overlap.' });
    expect(error).not.toBeInstanceOf(Error);
  },
);
