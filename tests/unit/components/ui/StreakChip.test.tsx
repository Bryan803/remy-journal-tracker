import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StreakChip } from '@/components/ui';

describe('StreakChip', () => {
  it('renders nothing below 2', () => {
    const { container, rerender } = render(<StreakChip count={1} unit="day" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StreakChip count={0} unit="week" capped />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StreakChip count={Number.NaN} unit="day" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a day streak with its spoken label and a hidden emoji', () => {
    render(<StreakChip count={5} unit="day" />);
    const chip = screen.getByRole('img', { name: '5-day streak' });
    expect(chip).toHaveTextContent('🔥 5');
    expect(chip).toHaveClass('tabular-nums', 'rounded-full', 'text-xs');
  });

  it('shows weeks as "wk"', () => {
    render(<StreakChip count={3} unit="week" />);
    expect(screen.getByRole('img', { name: '3-week streak' })).toHaveTextContent('🔥 3 wk');
  });

  it('marks a capped streak with "+" and "or more"', () => {
    const { rerender } = render(<StreakChip count={5} unit="day" capped />);
    expect(screen.getByRole('img', { name: '5-day streak or more' })).toHaveTextContent('🔥 5+');
    rerender(<StreakChip count={8} unit="week" capped />);
    expect(screen.getByRole('img', { name: '8-week streak or more' })).toHaveTextContent('🔥 8+ wk');
  });
});
