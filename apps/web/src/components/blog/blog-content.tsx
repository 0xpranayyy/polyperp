import type { ReactNode } from 'react';
import { safeBlogLink, safeBlogMediaUrl, type BlogRichNode } from '@/lib/blog-content';
import { APP_URL } from '@/lib/brand';

const PUBLIC_MEDIA_BASE = process.env.NEXT_PUBLIC_R2_MEDIA_PUBLIC_BASE_URL || `${APP_URL}/blog-media`;

function markedText(text: string, marks: BlogRichNode['marks']): ReactNode {
  let result: ReactNode = text;
  for (const mark of marks ?? []) {
    if (mark.type === 'bold') result = <strong key="bold">{result}</strong>;
    else if (mark.type === 'italic') result = <em key="italic">{result}</em>;
    else if (mark.type === 'underline') result = <u key="underline">{result}</u>;
    else if (mark.type === 'strike') result = <s key="strike">{result}</s>;
    else if (mark.type === 'link' && mark.attrs?.href) {
      const href = safeBlogLink(mark.attrs.href);
      if (!href) continue;
      result = <a key="link" href={href} className="text-brand underline underline-offset-4 hover:text-white" {...(/^https:\/\//.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{result}</a>;
    }
  }
  return result;
}

function renderNode(node: BlogRichNode, index: number, mediaBase: string): ReactNode {
  const children = node.content?.map((child, childIndex) => renderNode(child, childIndex, mediaBase));
  switch (node.type) {
    case 'doc': return <>{children}</>;
    case 'text': return <span key={`text-${index}`}>{markedText(node.text ?? '', node.marks)}</span>;
    case 'paragraph': return <p key={index}>{children}</p>;
    case 'heading': return node.attrs?.level === 3 ? <h3 key={index}>{children}</h3> : <h2 key={index}>{children}</h2>;
    case 'bulletList': return <ul key={index}>{children}</ul>;
    case 'orderedList': return <ol key={index} start={Number(node.attrs?.start) || 1}>{children}</ol>;
    case 'listItem': return <li key={index}>{children}</li>;
    case 'blockquote': return <blockquote key={index}>{children}</blockquote>;
    case 'horizontalRule': return <hr key={index} />;
    case 'hardBreak': return <br key={index} />;
    case 'image': {
      const src = safeBlogMediaUrl(node.attrs?.src, mediaBase);
      if (!src) return null;
      return (
      <figure key={index} className="my-8">
        {/* Sources are restricted to the configured public R2 media origin before they reach this renderer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={String(node.attrs?.alt ?? '')} title={String(node.attrs?.title ?? '') || undefined} loading="lazy" className="h-auto max-h-[720px] w-full rounded-2xl border border-white/10 object-contain" />
        {node.attrs?.alt ? <figcaption className="mt-2 text-center text-xs text-text-dim">{String(node.attrs.alt)}</figcaption> : null}
      </figure>
      );
    }
    default: return null;
  }
}

export function BlogContent({ document, className = '', mediaBase = PUBLIC_MEDIA_BASE }: { document: BlogRichNode; className?: string; mediaBase?: string }) {
  return <div className={`blog-prose ${className}`}>{renderNode(document, 0, mediaBase)}</div>;
}
