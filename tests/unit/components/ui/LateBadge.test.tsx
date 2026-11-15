import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LateBadge } from '@/components/ui/LateBadge';

// The pill (outer span carrying data-tone and classes) around a visible text node.
const pill = (text: string) => screen.getByText(text).closest('[data-tone]') as HTMLElement;

describe('LateBadge', () => {
  it('renders nothing at 0, negative or non-finite days', () => {
    for (const days of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { container, unmount } = render(<LateBadge days={days} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('uses the warning tone at 1 and 2 days', () => {
    for (const days of [1, 2]) {
      const { unmount } = render(<LateBadge days={days} />);
      const badge = pill(`Late ${days}d`);
      expect(badge).toHaveAttribute('data-tone', 'warning');
      expect(badge.className).toContain('var(--warning)');
      expect(badge.className).toContain('bg-[var(--warning-soft)]');
      unmount();
    }
  });

  it('uses the danger tone at 3 or more days', () => {
    render(<LateBadge days={3} />);
    const badge = pill('Late 3d');
    expect(badge).toHaveAttribute('data-tone', 'danger');
    expect(badge.className).toContain('text-[var(--danger)]');
    expect(badge.className).toContain('bg-[var(--danger-soft)]');
  });

  it('announces plural and singular days as screen-reader text', () => {
    const { unmount } = render(<LateBadge days={3} />);
    expect(screen.getByText('Late 3 days')).toHaveClass('sr-only');
    unmount();
    render(<LateBadge days={1} />);
    expect(screen.getByText('Late 1 day')).toHaveClass('sr-only');
  });

  it('hides the abbreviated visible text from screen readers', () => {
    render(<LateBadge days={2} />);
    expect(screen.getByText('Late 2d')).toHaveAttribute('aria-hidden', 'true');
    expect(pill('Late 2d')).not.toHaveAttribute('aria-label');
  });

  it('shows visible text and accepts a className', () => {
    render(<LateBadge days={2} className="ml-2" />);
    const badge = pill('Late 2d');
    expect(badge.tagName).toBe('SPAN');
    expect(badge.className).toContain('ml-2');
  });
});
