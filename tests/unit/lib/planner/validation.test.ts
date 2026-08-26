import { describe, expect, it } from 'vitest';
import { validateLogFields, validateLogValues } from '@/lib/planner/validation';

describe('planner daily-log validation', () => {
  it('accepts every supported typed value including signed decimals', () => {
    const fields = validateLogFields([
      { id: 'short', label: 'Short', type: 'short_text' }, { id: 'long', label: 'Long', type: 'long_text' },
      { id: 'number', label: 'Number', type: 'number' }, { id: 'time', label: 'Time', type: 'time' },
      { id: 'check', label: 'Check', type: 'checkbox' }, { id: 'rating', label: 'Rating', type: 'rating' },
      { id: 'choice', label: 'Choice', type: 'single_choice', options: ['A', 'B'] },
    ]);
    expect(validateLogValues(fields, { short: 'Okay', long: 'Reflection', number: -2.5, time: '07:30', check: true, rating: 4, choice: 'B' })).toMatchObject({ number: -2.5, rating: 4, choice: 'B' });
  });

  it('rejects invalid ratings and single-choice values', () => {
    expect(() => validateLogValues([{ id: 'mood', label: 'Mood', type: 'rating' }], { mood: 6 })).toThrow('1 to 5');
    expect(() => validateLogValues([{ id: 'meal', label: 'Meal', type: 'single_choice', options: ['Lunch'] }], { meal: 'Dinner' })).toThrow('invalid choice');
  });
});
