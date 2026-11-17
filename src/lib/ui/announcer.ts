import { useCallback, useState } from 'react';

/**
 * Text for a visually hidden polite status region. Announcing the same text twice in a row appends a
 * no-break space so the region's content still changes and screen readers speak it again.
 */
export function useAnnouncer(): [message: string, announce: (text: string) => void] {
  const [message, setMessage] = useState('');
  const announce = useCallback((text: string) => setMessage((current) => (current === text ? `${text} ` : text)), []);
  return [message, announce];
}
