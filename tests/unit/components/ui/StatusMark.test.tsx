import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusMark } from '@/components/ui/StatusMark';

describe('StatusMark', () => {
  it('renders only the ring when not done', () => {
    const { container } = render(<StatusMark done={false} />);
    expect(container.querySelector('circle.status-mark__ring')).not.toBeNull();
    expect(container.querySelector('.status-mark__sigil')).toBeNull();
    expect(container.querySelector('.status-mark--done')).toBeNull();
  });

  it('renders the sigil paths when done', () => {
    const { container } = render(<StatusMark done />);
    expect(container.querySelector('circle.status-mark__ring')).not.toBeNull();
    const sigil = container.querySelector('.status-mark__sigil');
    expect(sigil).not.toBeNull();
    // Two sigil strokes: the vertical spike and the horizontal spearhead shaft.
    expect(sigil!.querySelectorAll('path').length).toBe(2);
    expect(container.querySelector('.status-mark--done')).not.toBeNull();
  });

  it('is decorative (aria-hidden) so the parent control carries the label', () => {
    const { container } = render(<StatusMark done />);
    expect(container.querySelector('.status-mark')?.getAttribute('aria-hidden')).toBe('true');
  });
});
