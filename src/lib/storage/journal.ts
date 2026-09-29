import imageCompression from 'browser-image-compression';
import { createClient } from '@/lib/supabase/client';
import { assertDateKey } from '@/lib/calendar-date';

const BUCKET_NAME = 'journal-images';
export const MAX_SOURCE_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_STORED_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const TARGET_STORED_FILE_SIZE_MB = 2;
export const MAX_IMAGE_DIMENSION_PX = 2048;

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];

const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const EXTENSIONS_BY_MIME_TYPE: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export type JournalImageUploadStage = 'compressing' | 'uploading';

export interface SignedJournalImage {
  path: string;
  signedUrl: string;
  url: string;
}

export interface JournalImageUploadData extends SignedJournalImage {
  originalFilename: string;
  originalSize: number;
  storedSize: number;
  mimeType: string;
  storagePath: string;
}

interface UploadResult {
  data: JournalImageUploadData | null;
  error: Error | null;
}

interface DeleteResult {
  error: Error | null;
}

export function isStoragePath(value: string): boolean {
  return /^[A-Za-z0-9_-]+\/(?:\d{4}-\d{2}-\d{2}\/)?[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(value);
}

export function toStoragePath(value: string): string | null {
  if (isStoragePath(value)) return value;
  const match = value.match(
    new RegExp(`storage/v1/object/public/${BUCKET_NAME}/([^?]+)$`)
  );
  return match?.[1] && isStoragePath(match[1]) ? match[1] : null;
}

export async function createSignedJournalImageUrl(
  path: string
): Promise<SignedJournalImage | null> {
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

function getImageMimeType(file: File): string | null {
  const mimeType = file.type.toLowerCase();
  if (ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return mimeType;
  }

  return MIME_TYPES_BY_EXTENSION[getFileExtension(file.name).toLowerCase()] ?? null;
}

function isHeic(mimeType: string): boolean {
  return mimeType === 'image/heic' || mimeType === 'image/heif';
}

function supportsWebPEncoding(): boolean {
  if (typeof document === 'undefined') return false;

  try {
    const canvas = document.createElement('canvas');
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

export function buildJournalImagePath(userId: string, entryDate: string, originalFilename: string, mimeType: string): string {
  assertDateKey(entryDate);
  if (!/^[A-Za-z0-9_-]+$/.test(userId)) throw new Error('Invalid user id');
  const sanitizedName = sanitizeFilename(originalFilename.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')) || 'image';
  const extension = getFileExtension(sanitizedName);
  const baseFilename = extension
    ? sanitizedName.slice(0, -extension.length)
    : sanitizedName;
  const outputExtension = EXTENSIONS_BY_MIME_TYPE[mimeType] ?? '.jpg';

  return `${userId}/${entryDate}/${entryDate}_${baseFilename || 'image'}_${crypto.randomUUID().slice(0, 8)}${outputExtension}`;
}

async function convertHeicToJpeg(file: File): Promise<File> {
  const { default: heic2any } = await import('heic2any');
  const converted = await heic2any({
    blob: file,
    toType: 'image/jpeg',
    quality: 0.92,
  });
  const jpegBlob = Array.isArray(converted) ? converted[0] : converted;

  if (!jpegBlob) {
    throw new Error('Unable to convert this HEIC image');
  }

  return new File([jpegBlob], 'converted.jpg', {
    type: 'image/jpeg',
    lastModified: file.lastModified,
  });
}

export async function uploadJournalImage(
  file: File,
  userId: string,
  onProgress?: (stage: JournalImageUploadStage) => void,
  entryDate?: string
): Promise<UploadResult> {
  try {
    const inputMimeType = getImageMimeType(file);
    if (!inputMimeType) {
      return {
        data: null,
        error: new Error(
          `Invalid file type. Allowed types: ${ALLOWED_IMAGE_TYPES.join(', ')}`
        ),
      };
    }

    if (file.size > MAX_SOURCE_FILE_SIZE_BYTES) {
      return {
        data: null,
        error: new Error('Images must be 25 MB or smaller before compression'),
      };
    }

    onProgress?.('compressing');
    const sourceFile = isHeic(inputMimeType)
      ? await convertHeicToJpeg(file)
      : file;
    const requestedMimeType = supportsWebPEncoding()
      ? 'image/webp'
      : 'image/jpeg';

    const options = {
      maxSizeMB: TARGET_STORED_FILE_SIZE_MB,
      maxWidthOrHeight: MAX_IMAGE_DIMENSION_PX,
      useWebWorker: true,
      fileType: requestedMimeType,
      initialQuality: 0.82,
      preserveExif: false,
    };

    const compressedFile = await imageCompression(sourceFile, options);

    if (compressedFile.size > MAX_STORED_FILE_SIZE_BYTES) {
      return {
        data: null,
        error: new Error(
          'This image is still larger than the 5 MB storage limit after compression'
        ),
      };
    }

    const outputMimeType =
      EXTENSIONS_BY_MIME_TYPE[compressedFile.type] && compressedFile.type
        ? compressedFile.type
        : requestedMimeType;
    const filePath = entryDate
      ? buildJournalImagePath(userId, entryDate, file.name, outputMimeType)
      : `${userId}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}${EXTENSIONS_BY_MIME_TYPE[outputMimeType] ?? '.jpg'}`;

    const supabase = createClient();
    onProgress?.('uploading');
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

    return {
      data: {
        ...signed,
        originalSize: file.size,
        originalFilename: file.name,
        storedSize: compressedFile.size,
        mimeType: outputMimeType,
        storagePath: data.path,
      },
      error: null,
    };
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
