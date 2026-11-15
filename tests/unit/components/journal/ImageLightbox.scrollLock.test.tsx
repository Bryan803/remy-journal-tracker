import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageLightbox } from '@/components/journal/ImageLightbox';
import { Modal } from '@/components/ui/Modal';

const images = [{ id: 'a', path: 'p/a', src: 'data:image/png;base64,', alt: 'A' }];

function Layers({ open }: { open: boolean }) {
  if (!open) return null;
  return (
    <>
      <Modal isOpen onClose={vi.fn()} title="Under">x</Modal>
      <ImageLightbox images={images} activeIndex={0} onActiveIndexChange={vi.fn()} onClose={vi.fn()} onRefreshImage={vi.fn()} />
    </>
  );
}

describe('ImageLightbox scroll lock', () => {
  afterEach(() => { document.body.style.overflow = ''; });

  it('releases the page scroll when it closes in the same commit as a dialog under it', () => {
    const { rerender } = render(<Layers open />);
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<Layers open={false} />);
    expect(document.body.style.overflow).toBe('');
  });
});
