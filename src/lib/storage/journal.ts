import imageCompression from 'browser-image-compression';
import { createClient } from '@/lib/supabase/client';

const BUCKET_NAME = 'journal-images';
const MAX_FILE_SIZE_MB = 5;
const MAX_WIDTH_PX = 1920;
const MAX_HEIGHT_PX = 1920;

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

interface UploadResult {
  data: { path: string; signedUrl: string; url: string } | null;
  error: Error | null;
}

interface DeleteResult {
  error: Error | null;
}

function isStoragePath(value: string): boolean {
  return /^[^/]+\/[A-Za-z0-9._-]+$/.test(value);
}

function toStoragePath(value: string): string | null {
  if (isStoragePath(value)) return value;
  const match = value.match(
    new RegExp(`storage/v1/object/public/${BUCKET_NAME}/([^?]+)$`)
  );
  return match?.[1] && isStoragePath(match[1]) ? match[1] : null;
}

export async function createSignedJournalImageUrl(
  path: string
): Promise<UploadResult['data']> {
  const storagePath = toStoragePath(path);
  if (!storagePath) return null;

  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrl(storagePath, 60 * 60);

  return error || !data?.signedUrl
    ? null
    : { path: storagePath, signedUrl: data.signedUrl, url: data.signedUrl };
}

function sanitizeFilename(filename: string): string {
  const maxLength = 200;

  let sanitized = filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '');

  const lastDotIndex = sanitized.lastIndexOf('.');
  if (lastDotIndex !== -1 && sanitized.length > maxLength) {
    const extension = sanitized.slice(lastDotIndex);
    const nameWithoutExt = sanitized.slice(0, lastDotIndex);
    sanitized =
      nameWithoutExt.slice(0, maxLength - extension.length) + extension;
  } else if (sanitized.length > maxLength) {
    sanitized = sanitized.slice(0, maxLength);
  }

  return sanitized;
}

function getFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot === -1) return '';
  return filename.slice(lastDot);
}

export async function uploadJournalImage(
  file: File,
  userId: string
): Promise<UploadResult> {
  try {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      return {
        data: null,
        error: new Error(
          `Invalid file type. Allowed types: ${ALLOWED_IMAGE_TYPES.join(', ')}`
        ),
      };
    }

    const options = {
      maxSizeMB: MAX_FILE_SIZE_MB,
      maxWidthOrHeight: Math.max(MAX_WIDTH_PX, MAX_HEIGHT_PX),
      useWebWorker: true,
      fileType: file.type,
    };

    const compressedFile = await imageCompression(file, options);

    const timestamp = Date.now();
    const sanitizedName = sanitizeFilename(file.name);
    const extension = getFileExtension(sanitizedName) || '.jpg';
    const baseFilename = sanitizedName.replace(extension, '');
    const filename = `${timestamp}_${baseFilename}${extension}`;
    const filePath = `${userId}/${filename}`;

    const supabase = createClient();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(filePath, compressedFile, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) {
      return { data: null, error };
    }

    const signed = await createSignedJournalImageUrl(data.path);
    if (!signed) {
      await supabase.storage.from(BUCKET_NAME).remove([data.path]);
      return {
        data: null,
        error: new Error('Unable to create a signed image URL'),
      };
    }

    return { data: signed, error: null };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Upload failed'),
    };
  }
}

export async function deleteJournalImage(path: string): Promise<DeleteResult> {
  try {
    const storagePath = toStoragePath(path);
    if (!storagePath) {
      return {
        error: new Error('Invalid journal image path'),
      };
    }

    const supabase = createClient();
    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .remove([storagePath]);

    if (error) {
      return { error };
    }

    return { error: null };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error('Delete failed'),
    };
  }
}
