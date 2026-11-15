import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');

function themeTokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThan(-1);
  const body = css.slice(start, css.indexOf('\n}', start));
  const tokens: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) tokens[m[1]] = m[2];
  return tokens;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const themes = { light: ':root', dark: '.dark', peach: '.peach-blossom' };
const surfaces = ['background', 'card', 'secondary'];

describe.each(Object.entries(themes))('%s theme contrast', (_name, selector) => {
  const t = themeTokens(selector);
  it.each(surfaces)('muted-foreground on %s is at least 4.5:1', (s) => {
    expect(contrast(t['muted-foreground'], t[s])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(surfaces)('ring on %s is at least 3:1', (s) => {
    expect(contrast(t.ring, t[s])).toBeGreaterThanOrEqual(3);
  });
});
