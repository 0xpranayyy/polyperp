import { describe, expect, it } from 'vitest';
import { safeBlogLink, sanitizeBlogDocument, validateCoverImage } from './blog-content';

const MEDIA = 'https://media.perpsx.test';

describe('blog content safety', () => {
  it('keeps only supported rich-text nodes and safe HTTPS or local links', () => {
    const doc = sanitizeBlogDocument({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'read this', marks: [{ type: 'link', attrs: { href: 'https://docs.example/path' } }, { type: 'bold' }] },
    ] }] }, MEDIA);
    expect(doc.content[0].content?.[0].marks).toEqual([{ type: 'link', attrs: { href: 'https://docs.example/path' } }, { type: 'bold' }]);
    expect(safeBlogLink('/blog/guide')).toBe('/blog/guide');
    expect(safeBlogLink('javascript:alert(1)')).toBeNull();
    expect(safeBlogLink('//evil.test')).toBeNull();
    expect(() => sanitizeBlogDocument({ type: 'doc', content: [{ type: 'rawHtml' }] }, MEDIA)).toThrow();
  });

  it('restricts media to the dedicated HTTPS media origin and path', () => {
    expect(validateCoverImage(`${MEDIA}/blog/cover.webp`, MEDIA)).toBe(`${MEDIA}/blog/cover.webp`);
    expect(() => validateCoverImage('https://attacker.test/cover.webp', MEDIA)).toThrow();
    expect(() => sanitizeBlogDocument({ type: 'doc', content: [{ type: 'image', attrs: { src: 'https://attacker.test/x.png' } }] }, MEDIA)).toThrow();
    expect(() => sanitizeBlogDocument({ type: 'doc', content: [{ type: 'image', attrs: { src: `${MEDIA}/blog/x.png?sig=secret` } }] }, MEDIA)).toThrow();
  });
});
