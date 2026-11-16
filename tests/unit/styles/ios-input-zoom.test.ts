import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');

describe('iOS focus zoom guard', () => {
  it('gives text fields at least 16px on phone layouts so iOS does not zoom on focus', () => {
    const block = css.match(/@media \(max-width: 1023px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const rule = block.match(/([^{}]+)\{([^}]*font-size:\s*16px[^}]*)\}/);
    expect(rule, 'phone media block with a 16px font-size rule').not.toBeNull();
    const selector = rule![1];
    for (const tag of ['input', 'textarea', 'select']) expect(selector).toMatch(new RegExp(`(^|[\\s,])${tag}\\b`));
  });

  it('also targets .field-input/.planner-input, whose 14px class rule outranks a bare textarea/select selector', () => {
    const block = css.match(/@media \(max-width: 1023px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const selector = block.match(/([^{}]+)\{[^}]*font-size:\s*16px/)?.[1] ?? '';
    expect(selector).toContain('.field-input');
    expect(selector).toContain('.planner-input');
    expect(css.indexOf('@media (max-width: 1023px)')).toBeGreaterThan(css.indexOf('.planner-input {'));
  });
});
