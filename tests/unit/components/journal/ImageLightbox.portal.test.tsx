import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImageLightbox } from '@/components/journal/ImageLightbox';

const images = [{ id: 'a', path: 'p/a', src: 'data:image/png;base64,', alt: 'A' }];

describe('ImageLightbox layer', () => {
  it('renders in document.body at the modal layer, outside the page content', () => {
    const { container } = render(
      <main>
        <ImageLightbox images={images} activeIndex={0} onActiveIndexChange={vi.fn()} onClose={vi.fn()} onRefreshImage={vi.fn()} />
      </main>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Image viewer' });
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.className).toContain('z-50');
  });
});
