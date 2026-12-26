import { useCallback, useEffect, useRef, useState } from 'react';
import { createSignedJournalImageUrl } from '@/lib/storage/journal';

const MIN_REFRESH_GAP_MS = 60_000;

/** Short-lived signed URLs keyed by stored image path. `refresh` is for an image that failed to load, usually an expired link. */
export function useSignedImageUrls(paths: string[]) {
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const refreshedAt = useRef(new Map<string, number>());
  const pathList = paths.join('\n');

  useEffect(() => {
    let active = true;
    refreshedAt.current.clear();
    const wanted = pathList ? pathList.split('\n') : [];
    void Promise.all(
      wanted.map(async (path) => {
        const signed = await createSignedJournalImageUrl(path).catch(() => null);
        return signed ? [[path, signed.signedUrl]] : [];
      })
    ).then((entries) => {
      if (active) setSignedUrls((current) => ({ ...current, ...Object.fromEntries(entries.flat()) }));
    });
    return () => { active = false; };
  }, [pathList]);

  const refresh = useCallback(async (path: string) => {
    // A new link that fails right away means the file is missing, so asking again at once would only loop.
    const last = refreshedAt.current.get(path);
    if (last !== undefined && Date.now() - last < MIN_REFRESH_GAP_MS) return;
    refreshedAt.current.set(path, Date.now());

    const signed = await createSignedJournalImageUrl(path).catch(() => null);
    if (signed) setSignedUrls((current) => ({ ...current, [path]: signed.signedUrl }));
    else refreshedAt.current.delete(path);
  }, []);

  return { signedUrls, refresh };
}
