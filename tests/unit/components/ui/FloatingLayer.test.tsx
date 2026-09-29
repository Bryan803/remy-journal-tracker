import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, describe, beforeEach, afterEach, vi } from 'vitest';
import { FloatingLayer } from '@/components/ui/FloatingLayer';

// jsdom does not lay out elements, so we control the viewport and the measured sizes.
function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

// FloatingLayer measures its own wrapper's scrollHeight/scrollWidth. jsdom reports 0,
// so we expose the content size the harness declares via data-* attributes.
function stubScrollMetrics() {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      const declared = this.querySelector<HTMLElement>('[data-content-height]')?.dataset.contentHeight;
      return declared ? Number(declared) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get() {
      return 120;
    },
  });
}

function Harness({ rect, contentHeight }: { rect: DOMRect; contentHeight: number }) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button
        ref={(node) => {
          if (node) {
            anchorRef.current = node;
            node.getBoundingClientRect = () => rect;
          }
        }}
        data-testid="anchor"
      >
        anchor
      </button>
      <FloatingLayer anchorRef={anchorRef} open onDismiss={() => {}}>
        <div data-testid="layer" data-content-height={contentHeight}>
          content
        </div>
      </FloatingLayer>
    </div>
  );
}

const rectAt = (top: number, height = 40): DOMRect =>
  ({ top, bottom: top + height, left: 100, right: 260, width: 160, height, x: 100, y: top, toJSON: () => ({}) } as DOMRect);

describe('FloatingLayer', () => {
  beforeEach(() => {
    setViewport(1024, 768);
    stubScrollMetrics();
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens downward when there is room below', () => {
    render(<Harness rect={rectAt(100)} contentHeight={200} />);
    const layer = screen.getByTestId('layer').parentElement as HTMLElement;
    // Anchor bottom = 140, gap 4 → top ≈ 144, below the anchor.
    expect(parseFloat(layer.style.top)).toBeGreaterThanOrEqual(140);
  });

  it('opens upward when the anchor is near the bottom and there is more room above', () => {
    // Anchor bottom at 750 of 768: only 18px below, plenty above.
    render(<Harness rect={rectAt(710)} contentHeight={200} />);
    const layer = screen.getByTestId('layer').parentElement as HTMLElement;
    // Opening up places the top well above the anchor top (710).
    expect(parseFloat(layer.style.top)).toBeLessThan(710);
  });
});
