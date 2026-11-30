import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = resolve(process.cwd(), 'src/app');
function pages(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? pages(join(directory, entry.name))
    : entry.name === 'page.tsx' ? [join(directory, entry.name)] : []);
}

describe('route loading coverage', () => {
  it.each(pages(app).map(page => [relative(app, page), page]))('%s has its own loading shape or the shared Settings shape', (_name, page) => {
    const segment = dirname(page);
    const ownLoading = existsSync(join(segment, 'loading.tsx'));
    const settingsChild = relative(app, segment).startsWith(`settings/`);
    expect(ownLoading || settingsChild && existsSync(join(app, 'settings/loading.tsx'))).toBe(true);
  });
});
