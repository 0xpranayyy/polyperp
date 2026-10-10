import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createElement } from 'react';
import clsx from 'clsx';
import { render } from '@react-email/render';
import { EMAIL_TEMPLATES, type EmailTemplateId } from '@/emails';

export const metadata: Metadata = { title: 'Email previews', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Local preview of every email template with sample data. Not available in production. */
export default async function EmailPreviewPage({ searchParams }: { searchParams: Promise<{ t?: string; w?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.EMAIL_PREVIEW !== 'true') notFound();
  const { t, w } = await searchParams;
  const id = (t && t in EMAIL_TEMPLATES ? t : 'welcome') as EmailTemplateId;
  const tpl = EMAIL_TEMPLATES[id];
  const html = await render(createElement(tpl.component as never, tpl.sample as never));
  const mobile = w === 'mobile';

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-16 pt-6">
      <h1 className="text-2xl font-semibold tracking-tight">Email previews</h1>
      <p className="mt-1 text-sm text-text-muted">Sample data. Sent through Resend with RESEND_API_KEY and EMAIL_FROM.</p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {Object.entries(EMAIL_TEMPLATES).map(([key, v]) => (
          <Link key={key} href={`?t=${key}${mobile ? '&w=mobile' : ''}`}
            className={clsx('rounded-full border px-3 py-1.5 text-xs transition-colors', key === id ? 'border-white bg-white text-black' : 'border-border text-text-muted hover:text-white')}>
            {v.name}<span className="ml-1.5 opacity-60">{v.kind === 'marketing' ? 'marketing' : 'transactional'}</span>
          </Link>
        ))}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <Link href={`?t=${id}`} className={clsx('text-xs', !mobile ? 'text-white' : 'text-text-muted')}>Desktop</Link>
        <Link href={`?t=${id}&w=mobile`} className={clsx('text-xs', mobile ? 'text-white' : 'text-text-muted')}>Phone</Link>
      </div>
      <p className="mt-4 text-sm"><span className="text-text-muted">Subject:</span> {tpl.subject}</p>
      <div className="mt-3 overflow-x-auto rounded-[var(--radius-panel)] border border-border bg-[#050505] p-3">
        <iframe title={`${tpl.name} email`} srcDoc={html} className="mx-auto block h-[1100px] rounded-lg border-0 bg-[#050505]" style={{ width: mobile ? 375 : 640 }} />
      </div>
    </div>
  );
}
