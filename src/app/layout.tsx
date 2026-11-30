import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { ThemeColorMeta } from '@/components/layout/ThemeColorMeta';
import { AppShell } from '@/components/layout/AppShell';
import { DeferredViewRefresh } from '@/components/layout/DeferredViewRefresh';
import { ToastProvider } from '@/components/ui/Toast';
import { Plus_Jakarta_Sans, Fraunces } from 'next/font/google';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta-sans',
  display: 'swap',
});

// Editorial variable serif used for large display headings — gives the warm,
// crafted feel the sans alone can't, while body copy stays on Plus Jakarta Sans.
const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-fraunces',
  display: 'swap',
  axes: ['opsz', 'SOFT'],
});

export const metadata: Metadata = {
  title: 're;my - Habit Tracker & Journal',
  description: 'Track your habits and journal your thoughts',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 're;my',
    statusBarStyle: 'default',
  },
  icons: {
    icon: '/icon-192.png',
    apple: '/icon-192.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Pre-hydration fallback for the browser chrome, keyed to the OS scheme. Once the client knows the
  // exact next-themes value, <ThemeColorMeta> overrides this with the precise theme colour (including
  // peach blossom, which a media query can't distinguish from dark).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f3ed' },
    { media: '(prefers-color-scheme: dark)', color: '#171b18' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning data-scroll-behavior="smooth">
      <body className={`${plusJakartaSans.variable} ${fraunces.variable} min-h-dvh antialiased`}>
        <ThemeProvider>
          <ThemeColorMeta />
          <DeferredViewRefresh />
          <ToastProvider>
            <AppShell>{children}</AppShell>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
