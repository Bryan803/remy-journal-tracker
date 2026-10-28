'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';

// Each theme's --background, mirrored from globals.css so the browser chrome (address bar, PWA
// status bar) matches the actual chosen theme — including peach blossom, which a prefers-color-scheme
// media query can't distinguish from dark.
const THEME_COLORS: Record<string, string> = {
  light: '#f6f3ed',
  dark: '#171b18',
  'peach-blossom': '#292929',
};

/**
 * ThemeColorMeta — keeps <meta name="theme-color"> in sync with the resolved next-themes value.
 * The static per-scheme themeColor in layout.tsx remains the pre-hydration fallback; this refines
 * it once the client knows the exact theme (peach blossom in particular).
 */
export function ThemeColorMeta() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const color = THEME_COLORS[resolvedTheme ?? ''] ?? THEME_COLORS.light;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', color);
  }, [resolvedTheme]);

  return null;
}
