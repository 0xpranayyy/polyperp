export type BlogRichNode = {
  type: string;
  text?: string;
  attrs?: Record<string, string | number | null>;
  marks?: { type: string; attrs?: Record<string, string | null> }[];
  content?: BlogRichNode[];
};

export type BlogRichDocument = BlogRichNode & { type: 'doc'; content: BlogRichNode[] };

export class BlogContentError extends Error {
  constructor(readonly code: string) { super(code); }
}

const NODE_TYPES = new Set(['doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule', 'hardBreak', 'image', 'text']);
const MARK_TYPES = new Set(['bold', 'italic', 'underline', 'strike', 'link']);

export function safeBlogLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (value.startsWith('#')) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

export function safeBlogMediaUrl(value: unknown, publicBase: string): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const base = new URL(publicBase);
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname.replace(/\/$/, '')}/`)
      || url.username || url.password || url.search || url.hash) return null;
    return url.toString();
  } catch { return null; }
}

/** Normalize editor JSON into a deliberately small, safe content schema. */
export function sanitizeBlogDocument(value: unknown, publicMediaBase: string): BlogRichDocument {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BlogContentError('invalid_content');
  const input = value as Record<string, unknown>;
  if (input.type !== 'doc' || !Array.isArray(input.content)) throw new BlogContentError('invalid_content');
  let nodeCount = 0;
  const walk = (raw: unknown, depth: number): BlogRichNode => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth > 24 || ++nodeCount > 3000) throw new BlogContentError('invalid_content');
    const node = raw as Record<string, unknown>;
    if (typeof node.type !== 'string' || !NODE_TYPES.has(node.type)) throw new BlogContentError('unsupported_content');
    const clean: BlogRichNode = { type: node.type };
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || node.text.length > 50_000) throw new BlogContentError('invalid_content');
      clean.text = node.text;
    }
    if (node.type === 'heading') {
      const level = (node.attrs as Record<string, unknown> | undefined)?.level;
      if (level !== 2 && level !== 3) throw new BlogContentError('unsupported_content');
      clean.attrs = { level };
    }
    if (node.type === 'orderedList') {
      const start = (node.attrs as Record<string, unknown> | undefined)?.start;
      clean.attrs = { start: Number.isSafeInteger(start) && Number(start) > 0 ? Number(start) : 1 };
    }
    if (node.type === 'image') {
      const attrs = node.attrs && typeof node.attrs === 'object' ? node.attrs as Record<string, unknown> : {};
      const src = safeBlogMediaUrl(attrs.src, publicMediaBase);
      if (!src) throw new BlogContentError('invalid_image_url');
      clean.attrs = {
        src,
        alt: typeof attrs.alt === 'string' ? attrs.alt.slice(0, 300) : '',
        title: typeof attrs.title === 'string' ? attrs.title.slice(0, 300) : null,
      };
    }
    if (node.type === 'text' && Array.isArray(node.marks)) {
      clean.marks = node.marks.map((rawMark) => {
        if (!rawMark || typeof rawMark !== 'object' || Array.isArray(rawMark)) throw new BlogContentError('invalid_content');
        const mark = rawMark as Record<string, unknown>;
        if (typeof mark.type !== 'string' || !MARK_TYPES.has(mark.type)) throw new BlogContentError('unsupported_content');
        if (mark.type !== 'link') return { type: mark.type };
        const attrs = mark.attrs && typeof mark.attrs === 'object' ? mark.attrs as Record<string, unknown> : {};
        const href = safeBlogLink(attrs.href);
        if (!href) throw new BlogContentError('invalid_link');
        return { type: 'link', attrs: { href } };
      });
    }
    if (Array.isArray(node.content)) clean.content = node.content.map((child) => walk(child, depth + 1));
    else if (['doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote'].includes(node.type)) clean.content = [];
    return clean;
  };
  return walk(input, 0) as BlogRichDocument;
}

export function validateCoverImage(value: unknown, publicMediaBase: string): string | null {
  if (value == null || value === '') return null;
  const safe = safeBlogMediaUrl(value, publicMediaBase);
  if (!safe) throw new BlogContentError('invalid_image_url');
  return safe;
}
