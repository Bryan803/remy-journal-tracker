import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusMark } from '@/components/ui/StatusMark';

describe('StatusMark', () => {
  it('keeps the sigil mounted but not in the done state when not done', () => {
    const { container } = render(<StatusMark done={false} />);
    expect(container.querySelector('circle.status-mark__ring')).not.toBeNull();
    expect(container.querySelector('.status-mark__sigil')).not.toBeNull();
    expect(container.querySelector('.status-mark--done')).toBeNull();
  });

  it('keeps the same sigil node across done and undone so the change can transition both ways', () => {
    const { container, rerender } = render(<StatusMark done={false} />);
    const sigil = container.querySelector('.status-mark__sigil');
    rerender(<StatusMark done />);
    expect(container.querySelector('.status-mark__sigil')).toBe(sigil);
    expect(container.querySelector('.status-mark--done')).not.toBeNull();
    rerender(<StatusMark done={false} />);
    expect(container.querySelector('.status-mark__sigil')).toBe(sigil);
    expect(container.querySelector('.status-mark--done')).toBeNull();
  });

  it('normalises the sigil path length so the draw-in can run on stroke-dashoffset', () => {
    const { container } = render(<StatusMark done />);
    container.querySelectorAll('.status-mark__sigil path').forEach((path) => expect(path.getAttribute('pathLength')).toBe('1'));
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
