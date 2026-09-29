import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DateChips } from '@/components/ui/DateChips';

describe('DateChips', () => {
  it('selects yesterday, today, and tomorrow relative to todayKey', () => {
    const onSelect = vi.fn();
    render(<DateChips todayKey="2026-09-15" value="2026-09-15" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-09-14');
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-09-16');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-09-15');
  });

  it('marks the chip matching the current value as pressed', () => {
    render(<DateChips todayKey="2026-09-15" value="2026-09-14" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Yesterday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false');
  });
});
