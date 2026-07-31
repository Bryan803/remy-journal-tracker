import { describe, it, expect } from 'vitest';
import {
  stripMarkdown,
  truncate,
  getMarkdownPreview,
} from '@/lib/utils/markdown';

describe('stripMarkdown', () => {
  it('should remove headers', () => {
    expect(stripMarkdown('# Header 1')).toBe('Header 1');
    expect(stripMarkdown('## Header 2')).toBe('Header 2');
    expect(stripMarkdown('### Header 3')).toBe('Header 3');
    expect(stripMarkdown('###### Header 6')).toBe('Header 6');
  });

  it('should remove bold formatting', () => {
    expect(stripMarkdown('**bold text**')).toBe('bold text');
    expect(stripMarkdown('__bold text__')).toBe('bold text');
  });

  it('should remove italic formatting', () => {
    expect(stripMarkdown('*italic text*')).toBe('italic text');
    expect(stripMarkdown('_italic text_')).toBe('italic text');
  });

  it('should remove inline code', () => {
    expect(stripMarkdown('`code`')).toBe('');
    expect(stripMarkdown('text with `code` inside')).toBe('text with  inside');
  });

  it('should remove code blocks', () => {
    expect(stripMarkdown('```javascript\nconst x = 1;\n```')).toBe('');
  });

  it('should preserve link text and remove URL', () => {
    expect(stripMarkdown('[click here](https://example.com)')).toBe(
      'click here'
    );
    expect(
      stripMarkdown('Check out [this link](https://example.com) for more')
    ).toBe('Check out this link for more');
  });

  it('should remove images entirely', () => {
    expect(stripMarkdown('![alt text](image.jpg)')).toBe('');
    expect(stripMarkdown('text ![image](url) more text')).toBe(
      'text  more text'
    );
  });

  it('should replace newlines with spaces', () => {
    expect(stripMarkdown('line 1\nline 2')).toBe('line 1 line 2');
    expect(stripMarkdown('line 1\n\n\nline 2')).toBe('line 1 line 2');
  });

  it('should trim whitespace', () => {
    expect(stripMarkdown('  text  ')).toBe('text');
    expect(stripMarkdown('\n\ntext\n\n')).toBe('text');
  });

  it('should handle complex markdown', () => {
    const markdown = `# My Journal Entry

Today I learned about **TypeScript** and _JavaScript_.

Check out [this article](https://example.com) for more info.

\`\`\`typescript
const x = 1;
\`\`\`

![screenshot](image.png)

That's all for today!`;

    const result = stripMarkdown(markdown);
    expect(result).toBe(
      "My Journal Entry Today I learned about TypeScript and JavaScript. Check out this article for more info. That's all for today!"
    );
  });

  it('should handle empty string', () => {
    expect(stripMarkdown('')).toBe('');
  });

  it('should handle plain text without markdown', () => {
    expect(stripMarkdown('Just plain text here.')).toBe(
      'Just plain text here.'
    );
  });
});

describe('truncate', () => {
  it('should return text unchanged if shorter than max length', () => {
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('exact len', 9)).toBe('exact len');
  });

  it('should truncate and add ellipsis for long text', () => {
    expect(truncate('this is a long text', 10)).toBe('this is a ...');
    expect(truncate('abcdefghij', 5)).toBe('abcde...');
  });

  it('should handle empty string', () => {
    expect(truncate('', 10)).toBe('');
  });

  it('should handle maxLength of 0', () => {
    expect(truncate('text', 0)).toBe('...');
  });
});

describe('getMarkdownPreview', () => {
  it('should return "Empty entry" for null content', () => {
    expect(getMarkdownPreview(null)).toBe('Empty entry');
  });

  it('should return "Empty entry" for empty string after stripping', () => {
    expect(getMarkdownPreview('')).toBe('Empty entry');
  });

  it('should strip markdown and truncate', () => {
    const markdown = '# Header\n\n**Bold text** and *italic* with `code`.';
    const preview = getMarkdownPreview(markdown, 30);
    expect(preview).toBe('Header Bold text and italic wi...');
  });

  it('should use default max length of 150', () => {
    const longText = 'A'.repeat(200);
    const preview = getMarkdownPreview(longText);
    expect(preview.length).toBe(153);
    expect(preview.endsWith('...')).toBe(true);
  });

  it('should not truncate short content', () => {
    const markdown = '# Short\n\nJust a brief note.';
    const preview = getMarkdownPreview(markdown);
    expect(preview).toBe('Short Just a brief note.');
    expect(preview.endsWith('...')).toBe(false);
  });

  it('should handle content with only markdown elements', () => {
    const markdown = '![image](url)';
    expect(getMarkdownPreview(markdown)).toBe('Empty entry');
  });
});
