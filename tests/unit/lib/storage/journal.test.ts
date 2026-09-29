import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  MAX_IMAGE_DIMENSION_PX,
  MAX_SOURCE_FILE_SIZE_BYTES,
  MAX_STORED_FILE_SIZE_BYTES,
  TARGET_STORED_FILE_SIZE_MB,
  deleteJournalImage,
  uploadJournalImage,
  buildJournalImagePath,
  isStoragePath,
  toStoragePath,
} from '@/lib/storage/journal';

const { mockImageCompression, mockHeic2any } = vi.hoisted(() => ({
  mockImageCompression: vi.fn(),
  mockHeic2any: vi.fn(),
}));

global.File = class MockFile {
  name: string;
  size: number;
  type: string;

  constructor(bits: BlobPart[], filename: string, options?: FilePropertyBag) {
    this.name = filename;
    this.size = bits.reduce((acc, bit) => {
      if (typeof bit === 'string') return acc + bit.length;
      if (bit instanceof Blob) return acc + bit.size;
      return acc;
    }, 0);
    this.type = options?.type || '';
  }
} as any;

global.Blob = class MockBlob {
  size: number;
  type: string;

  constructor(bits: BlobPart[], options?: BlobPropertyBag) {
    this.size = bits.reduce((acc, bit) => {
      if (typeof bit === 'string') return acc + bit.length;
      if (bit instanceof Blob) return acc + bit.size;
      return acc;
    }, 0);
    this.type = options?.type || '';
  }
} as any;

vi.mock('browser-image-compression', () => ({
  default: mockImageCompression,
}));

vi.mock('heic2any', () => ({
  default: mockHeic2any,
}));

const mockUpload = vi.fn();
const mockRemove = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    storage: {
      from: () => ({
        upload: mockUpload,
        remove: mockRemove,
        createSignedUrl: (path: string) => ({
          data: {
            signedUrl: `https://example.supabase.co/storage/v1/object/sign/journal-images/${path}`,
          },
          error: null,
        }),
        getPublicUrl: (path: string) => ({
          data: {
            publicUrl: `https://example.supabase.co/storage/v1/object/public/journal-images/${path}`,
          },
        }),
      }),
    },
  }),
}));

describe('Journal Storage Functions', () => {
  it('builds dated paths for Unicode filenames and accepts legacy paths', () => {
    for (const name of ['写真.jpg', '🌷.jpg', 'café.jpg']) {
      const path = buildJournalImagePath('user-123', '2026-09-30', name, 'image/webp');
      expect(path).toMatch(/^user-123\/2026-09-30\/2026-09-30_[A-Za-z0-9._-]+_[a-f0-9]{8}\.webp$/);
      expect(isStoragePath(path)).toBe(true);
      expect(toStoragePath(path)).toBe(path);
    }
    expect(isStoragePath('user-123/123_image.jpg')).toBe(true);
    expect(isStoragePath('user-123/../../secret')).toBe(false);
    expect(buildJournalImagePath('user-123', '2026-09-30', 'café.jpg', 'image/jpeg')).toContain('_cafe_');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/webp;base64,compressed'
    );
    mockImageCompression.mockImplementation(async (file: File) => {
      return new File(['compressed'], file.name, { type: file.type });
    });
    mockHeic2any.mockResolvedValue(
      new Blob(['converted image'], { type: 'image/jpeg' })
    );
    mockUpload.mockImplementation(async (path: string) => ({
      data: { path },
      error: null,
    }));
    mockRemove.mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('uploadJournalImage', () => {
    it('should upload and compress an image successfully', async () => {
      const file = new File(['test image content'], 'test.jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.url).toContain('journal-images/');
      expect(mockUpload).toHaveBeenCalled();
    });

    it('should generate unique filename with timestamp', async () => {
      const file1 = new File(['content1'], 'image.jpg', { type: 'image/jpeg' });
      const file2 = new File(['content2'], 'image.jpg', { type: 'image/jpeg' });
      const userId = 'user-123';

      const result1 = await uploadJournalImage(file1, userId);

      await new Promise((resolve) => setTimeout(resolve, 10));

      const result2 = await uploadJournalImage(file2, userId);

      expect(result1.data?.url).not.toBe(result2.data?.url);
    });

    it('should match the stored filename extension to the generated MIME type', async () => {
      const file = new File(['content'], 'photo.png', { type: 'image/png' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(result.data?.url).toContain('.png');
      expect(result.data?.mimeType).toBe('image/png');
    });

    it('should handle JPEG images', async () => {
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(mockUpload).toHaveBeenCalled();
    });

    it('should handle PNG images', async () => {
      const file = new File(['content'], 'screenshot.png', {
        type: 'image/png',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(mockUpload).toHaveBeenCalled();
    });

    it('should handle WebP images', async () => {
      const file = new File(['content'], 'photo.webp', { type: 'image/webp' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(mockUpload).toHaveBeenCalled();
    });

    it('should compress large images before upload', async () => {
      const largeContent = 'x'.repeat(24 * 1024 * 1024);
      const file = new File([largeContent], 'large.jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(mockUpload).toHaveBeenCalled();
      expect(mockImageCompression).toHaveBeenCalledWith(
        file,
        expect.objectContaining({
          maxSizeMB: TARGET_STORED_FILE_SIZE_MB,
          maxWidthOrHeight: MAX_IMAGE_DIMENSION_PX,
          initialQuality: 0.82,
          preserveExif: false,
        })
      );
    });

    it('should reject source images larger than 25 MB before compression', async () => {
      const file = new File(['content'], 'too-large.jpg', {
        type: 'image/jpeg',
      });
      Object.defineProperty(file, 'size', {
        value: MAX_SOURCE_FILE_SIZE_BYTES + 1,
      });

      const result = await uploadJournalImage(file, 'user-123');

      expect(result.error?.message).toContain('25 MB');
      expect(mockImageCompression).not.toHaveBeenCalled();
      expect(mockUpload).not.toHaveBeenCalled();
    });

    it('should convert HEIC files before compressing them', async () => {
      const file = new File(['heic source'], 'phone-photo.HEIC', {
        type: 'image/heic',
      });

      const result = await uploadJournalImage(file, 'user-123');

      expect(result.error).toBeNull();
      expect(mockHeic2any).toHaveBeenCalledWith(
        expect.objectContaining({ blob: file, toType: 'image/jpeg' })
      );
      expect(mockImageCompression).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'image/jpeg' }),
        expect.any(Object)
      );
    });

    it('should report compression and upload progress plus storage metadata', async () => {
      const stages: string[] = [];
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const result = await uploadJournalImage(file, 'user-123', (stage) => {
        stages.push(stage);
      });

      expect(stages).toEqual(['compressing', 'uploading']);
      expect(result.data).toMatchObject({
        originalSize: file.size,
        storedSize: 10,
        storagePath: expect.stringContaining('user-123/'),
      });
    });

    it('should reject images that remain above the bucket limit after compression', async () => {
      mockImageCompression.mockResolvedValueOnce(
        Object.assign(new File(['compressed'], 'large.jpg', { type: 'image/jpeg' }), {
          size: MAX_STORED_FILE_SIZE_BYTES + 1,
        })
      );
      const file = new File(['content'], 'large.jpg', { type: 'image/jpeg' });

      const result = await uploadJournalImage(file, 'user-123');

      expect(result.error?.message).toContain('5 MB');
      expect(mockUpload).not.toHaveBeenCalled();
    });

    it('should return error when upload fails', async () => {
      mockUpload.mockResolvedValueOnce({
        data: null,
        error: new Error('Upload failed'),
      });

      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeDefined();
      expect(result.data).toBeNull();
    });

    it('should handle non-image files gracefully', async () => {
      const file = new File(['content'], 'document.pdf', {
        type: 'application/pdf',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeDefined();
    });

    it('should sanitize filename', async () => {
      const file = new File(['content'], '../../../hack.jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      if (result.data?.url) {
        expect(result.data.url).not.toContain('../');
      }
    });

    it('should include userId in storage path', async () => {
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const userId = 'user-123';

      await uploadJournalImage(file, userId);

      const uploadCall = mockUpload.mock.calls[0];
      expect(uploadCall[0]).toContain('user-123');
    });
  });

  describe('deleteJournalImage', () => {
    it('should delete an image from storage', async () => {
      const url =
        'https://example.supabase.co/storage/v1/object/public/journal-images/user-123/image.jpg';

      const result = await deleteJournalImage(url);

      expect(result.error).toBeNull();
      expect(mockRemove).toHaveBeenCalled();
    });

    it('should extract correct path from public URL', async () => {
      const url =
        'https://example.supabase.co/storage/v1/object/public/journal-images/user-123/12345_photo.jpg';

      await deleteJournalImage(url);

      const removeCall = mockRemove.mock.calls[0];
      expect(removeCall[0]).toContain('user-123/12345_photo.jpg');
    });

    it('should handle delete errors gracefully', async () => {
      mockRemove.mockResolvedValueOnce({
        data: null,
        error: new Error('Delete failed'),
      });

      const url =
        'https://example.supabase.co/storage/v1/object/public/journal-images/user-123/image.jpg';

      const result = await deleteJournalImage(url);

      expect(result.error).toBeDefined();
    });

    it('should handle invalid URLs', async () => {
      const url = 'not-a-valid-url';

      const result = await deleteJournalImage(url);

      expect(result.error).toBeDefined();
    });

    it('should handle URLs from different buckets', async () => {
      const url =
        'https://example.supabase.co/storage/v1/object/public/other-bucket/image.jpg';

      const result = await deleteJournalImage(url);

      expect(result.error).toBeDefined();
    });
  });

  describe('Edge Cases', () => {
    it('should handle concurrent uploads', async () => {
      const file1 = new File(['content1'], 'image1.jpg', {
        type: 'image/jpeg',
      });
      const file2 = new File(['content2'], 'image2.jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const promises = [
        uploadJournalImage(file1, userId),
        uploadJournalImage(file2, userId),
      ];

      const results = await Promise.all(promises);

      results.forEach((result) => {
        expect(result.error).toBeNull();
      });
      expect(mockUpload).toHaveBeenCalledTimes(2);
    });

    it('should handle very long filenames', async () => {
      const longName = 'a'.repeat(200) + '.jpg';
      const file = new File(['content'], longName, { type: 'image/jpeg' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      if (result.data?.url) {
        const urlParts = result.data.url.split('/');
        const filename = urlParts[urlParts.length - 1];
        expect(filename.length).toBeLessThan(255);
      }
    });

    it('should handle special characters in filename', async () => {
      const file = new File(['content'], 'my photo (1) [final].jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
    });

    it('should handle files with no extension', async () => {
      const file = new File(['content'], 'image', { type: 'image/jpeg' });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
    });

    it('should handle files with multiple dots in name', async () => {
      const file = new File(['content'], 'my.photo.final.jpg', {
        type: 'image/jpeg',
      });
      const userId = 'user-123';

      const result = await uploadJournalImage(file, userId);

      expect(result.error).toBeNull();
      expect(result.data?.url).toContain('.jpg');
    });
  });
});
