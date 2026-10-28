'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import LinkExtension from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Underline from '@tiptap/extension-underline';
import { usePrivy } from '@privy-io/react-auth';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useCloudSync } from '@/lib/cloud-sync';
import { BlogContent } from '@/components/blog/blog-content';
import { safeBlogMediaUrl, type BlogRichDocument } from '@/lib/blog-content';
import type { BlogCategory, BlogPost, BlogStatus } from '@/lib/server/blog';
import { APP_URL } from '@/lib/brand';

type Gate = 'loading' | 'sign-in' | 'forbidden' | 'off' | 'ready' | 'error';
type HistoryItem = { id: number; actor: string; action: string; at: string | null; title: string; status: string };
type Draft = { id?: number; title: string; slug: string; summary: string; category: BlogCategory; content: BlogRichDocument; coverImage: string | null; coverAlt: string; author: string; seoTitle: string; seoDescription: string; publishAt: string };
const CATEGORIES: { id: BlogCategory; label: string }[] = [
  { id: 'product-updates', label: 'Product updates' }, { id: 'engineering', label: 'Engineering' }, { id: 'guides', label: 'Guides' }, { id: 'company', label: 'Company' },
];
const emptyDraft = (): Draft => ({ title: '', slug: '', summary: '', category: 'product-updates', content: { type: 'doc', content: [{ type: 'paragraph', content: [] }] }, coverImage: null, coverAlt: '', author: 'PerpsX Team', seoTitle: '', seoDescription: '', publishAt: '' });
const labelFor = (status: BlogStatus) => status[0].toUpperCase() + status.slice(1);
const MEDIA_BASE = process.env.NEXT_PUBLIC_R2_MEDIA_PUBLIC_BASE_URL || `${APP_URL}/blog-media`;

export function BlogStudio() {
  const [gate, setGate] = useState<Gate>('loading');
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { walletClient, address, authenticated, walletLoading } = usePolymarketWalletClient();
  const { login } = usePrivy();
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, link: false, underline: false }), LinkExtension.configure({ openOnClick: false, autolink: false, protocols: ['https'] }), Image.configure({ inline: false, allowBase64: false }), Underline],
    content: draft.content,
    editorProps: { attributes: { class: 'min-h-[360px] px-5 py-4 text-sm leading-7 text-white/85 outline-none' } },
    onUpdate: ({ editor: current }) => setDraft((old) => ({ ...old, content: current.getJSON() as BlogRichDocument })),
  });

  const load = useCallback(async () => {
    const response = await fetch('/api/studio/posts', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (!response) { setGate('error'); return; }
    if (response.status === 401) { setGate('sign-in'); return; }
    if (response.status === 403) { setGate('forbidden'); return; }
    if (response.status === 404) { setGate('off'); return; }
    if (!response.ok) { setGate('error'); return; }
    const body = await response.json();
    setPosts(body.posts ?? []);
    setGate('ready');
  }, []);
  useEffect(() => { void load(); }, [load]);

  const previewDocument = useMemo(() => draft.content, [draft.content]);
  const previewCover = safeBlogMediaUrl(draft.coverImage, MEDIA_BASE);
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const edit = (post: BlogPost) => {
    setPreview(false);
    setDraft({ ...post, seoTitle: post.seoTitle ?? '', seoDescription: post.seoDescription ?? '', publishAt: post.publishAt ? post.publishAt.slice(0, 16) : '' });
    editor?.commands.setContent(post.content);
    setHistory([]);
    void fetch(`/api/studio/posts/${post.id}/history`, { cache: 'no-store', credentials: 'same-origin' }).then((response) => response.ok ? response.json() : null).then((data) => setHistory(data?.history ?? [])).catch(() => setHistory([]));
  };
  const save = async (action: 'save' | 'schedule' | 'publish' | 'unpublish') => {
    setBusy(true); setMessage('');
    try {
      const publishAt = action === 'schedule' ? new Date(`${draft.publishAt}:00Z`).toISOString() : null;
      const response = await fetch('/api/studio/posts', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...draft, publishAt, action }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'save_failed');
      await load();
      if (result.post?.id) void fetch(`/api/studio/posts/${result.post.id}/history`, { cache: 'no-store', credentials: 'same-origin' }).then((historyResponse) => historyResponse.ok ? historyResponse.json() : null).then((data) => setHistory(data?.history ?? [])).catch(() => setHistory([]));
      if (action === 'unpublish') setMessage('Article unpublished and retained as a draft.');
      else { setDraft({ ...result.post, seoTitle: result.post.seoTitle ?? '', seoDescription: result.post.seoDescription ?? '', publishAt: result.post.publishAt?.slice(0, 16) ?? '' }); editor?.commands.setContent(result.post.content); setMessage(action === 'publish' ? 'Article published.' : action === 'schedule' ? 'Article scheduled (UTC).' : 'Draft saved.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message.replaceAll('_', ' ') : 'Could not save article.'); }
    finally { setBusy(false); }
  };
  const upload = async (file: File, inline: boolean) => {
    setBusy(true); setMessage('');
    try {
      const auth = await fetch('/api/studio/media', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': file.type }, body: file });
      const signed = await auth.json().catch(() => ({}));
      if (!auth.ok) throw new Error(signed.error === 'media_not_configured' ? 'Dedicated article media bucket is not configured yet.' : signed.error ?? 'upload_failed');
      if (inline) editor?.chain().focus().setImage({ src: signed.publicUrl, alt: file.name }).run();
      else { update('coverImage', signed.publicUrl); if (!draft.coverAlt) update('coverAlt', file.name.replace(/\.[^.]+$/, '')); }
      setMessage('Image uploaded. Save the article to keep the image reference.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Image upload failed.'); }
    finally { setBusy(false); }
  };

  if (gate === 'loading') return <main className="mx-auto max-w-6xl px-4 py-16 text-sm text-text-muted">Checking operator access…</main>;
  if (gate !== 'ready') return <main className="mx-auto max-w-2xl px-4 py-20"><Link href="/" className="text-sm text-text-muted hover:text-white">← PerpsX</Link><section className="mt-8 rounded-3xl border border-white/10 bg-white/[.025] p-7"><p className="text-xs font-semibold uppercase tracking-[.2em] text-brand">PerpsX Studio</p><h1 className="mt-3 text-3xl font-semibold">{gate === 'sign-in' ? 'Operator sign-in' : gate === 'forbidden' ? 'Operator access required' : gate === 'off' ? 'Studio unavailable' : 'Could not check access'}</h1><p className="mt-3 text-sm leading-6 text-text-muted">{gate === 'sign-in' ? 'Connect the operator wallet and sign in. This only authenticates the publishing workspace; it does not request trading approval or move funds.' : gate === 'forbidden' ? 'This wallet is not on the publishing operator allowlist.' : 'The publishing workspace could not be reached. Try again later.'}</p>{gate === 'sign-in' && <div className="mt-6 flex gap-3">{!authenticated || !address ? <button disabled={walletLoading} onClick={() => void login()} className="rounded-full bg-brand px-5 py-3 text-sm font-semibold text-black disabled:opacity-50">Connect operator wallet</button> : <button disabled={!walletClient || walletLoading || busy} onClick={async () => { if (!walletClient || !address) return; setBusy(true); try { await useCloudSync.getState().signIn(walletClient, address); await load(); } catch { setMessage('Wallet sign-in failed. Try again.'); } finally { setBusy(false); } }} className="rounded-full bg-brand px-5 py-3 text-sm font-semibold text-black disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in with wallet'}</button>}</div>}{message && <p role="status" className="mt-3 text-sm text-red-300">{message}</p>}</section></main>;

  return <main className="mx-auto max-w-[1500px] px-4 pb-20 pt-8 sm:px-8">
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-brand">PerpsX Publishing</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Studio</h1><p className="mt-2 text-sm text-text-muted">Create useful product updates, engineering notes, and guides.</p></div><Link href="/blog" className="text-sm text-text-muted hover:text-brand">View public blog ↗</Link></header>
    <div className="grid items-start gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-white/10 bg-white/[.02] p-4"><div className="flex items-center justify-between"><h2 className="font-medium">Articles</h2><button onClick={() => { setDraft(emptyDraft()); editor?.commands.setContent(emptyDraft().content); setPreview(false); }} className="rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-brand/50">New article</button></div><div className="mt-4 space-y-2">{posts.map((post) => <button key={post.id} onClick={() => edit(post)} className={`block w-full rounded-xl border p-3 text-left ${draft.id === post.id ? 'border-brand/40 bg-brand/[.06]' : 'border-white/[.07] hover:border-white/20'}`}><span className="block truncate text-sm font-medium">{post.title}</span><span className="mt-1 block text-xs text-text-dim">{labelFor(post.status)} · {post.updatedAt.slice(0, 10)}</span></button>)}{posts.length === 0 && <p className="py-5 text-sm text-text-dim">No articles yet.</p>}</div></aside>
      <section className="min-w-0 rounded-2xl border border-white/10 bg-white/[.02] p-4 sm:p-6">
        {draft.id && <p className="mb-4 text-xs text-text-dim">Editing article #{draft.id}. Saving a published article updates it immediately.</p>}
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs text-text-muted sm:col-span-2">Title<input value={draft.title} maxLength={140} onChange={(e) => { update('title', e.target.value); if (!draft.id) update('slug', e.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-brand/50" /></label>
          <label className="text-xs text-text-muted">URL slug<input value={draft.slug} maxLength={120} onChange={(e) => update('slug', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-brand/50" /></label>
          <label className="text-xs text-text-muted">Category<select value={draft.category} onChange={(e) => update('category', e.target.value as BlogCategory)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#111] px-3 py-2.5 text-sm text-white">{CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label className="text-xs text-text-muted sm:col-span-2">Summary<textarea value={draft.summary} maxLength={400} rows={2} onChange={(e) => update('summary', e.target.value)} className="mt-1.5 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-brand/50" /></label>
          <label className="text-xs text-text-muted">Byline<input value={draft.author} maxLength={80} onChange={(e) => update('author', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-brand/50" /></label>
          <label className="text-xs text-text-muted">Publish at (UTC)<input type="datetime-local" value={draft.publishAt} onChange={(e) => update('publishAt', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white" /><span className="mt-1 block text-[11px] text-text-dim">Schedule uses UTC exactly. Leave empty for drafts or publish now.</span></label>
          <label className="text-xs text-text-muted sm:col-span-2">Cover image (PNG, JPEG, or WebP; up to 4 MB)<input type="url" value={draft.coverImage ?? ''} onChange={(e) => update('coverImage', e.target.value || null)} placeholder="Upload an image or paste a dedicated media URL" className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white" /><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file, false); e.currentTarget.value = ''; }} className="mt-2 block max-w-full text-xs text-text-dim file:mr-3 file:rounded-full file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" /></label>
          {draft.coverImage && <label className="text-xs text-text-muted sm:col-span-2">Cover image alt text<input value={draft.coverAlt} maxLength={300} onChange={(e) => update('coverAlt', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white" /></label>}
          <label className="text-xs text-text-muted">SEO title<input value={draft.seoTitle} maxLength={70} onChange={(e) => update('seoTitle', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white" /></label>
          <label className="text-xs text-text-muted">SEO description<input value={draft.seoDescription} maxLength={170} onChange={(e) => update('seoDescription', e.target.value)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white" /></label>
        </div>
        <div className="mt-6 overflow-hidden rounded-2xl border border-white/10"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[.025] p-3"><div className="flex flex-wrap gap-1"><Tool onClick={() => editor?.chain().focus().toggleBold().run()} active={!!editor?.isActive('bold')}>Bold</Tool><Tool onClick={() => editor?.chain().focus().toggleItalic().run()}>Italic</Tool><Tool onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>H2</Tool><Tool onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}>H3</Tool><Tool onClick={() => editor?.chain().focus().toggleBulletList().run()}>List</Tool><Tool onClick={() => { const href = window.prompt('HTTPS link URL'); if (href) editor?.chain().focus().extendMarkRange('link').setLink({ href }).run(); }}>Link</Tool><label className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-xs text-text-muted hover:text-white">Inline image<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file, true); e.currentTarget.value = ''; }} /></label></div><button onClick={() => setPreview((value) => !value)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-text-muted hover:text-white">{preview ? 'Edit body' : 'Preview body'}</button></div>
          {preview ? <div className="min-h-[360px] p-6"><article><p className="text-xs font-semibold uppercase tracking-[.18em] text-brand">{CATEGORIES.find((item) => item.id === draft.category)?.label}</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">{draft.title || 'Article title'}</h1><p className="mt-3 text-text-muted">{draft.summary || 'Article summary'}</p>{previewCover && <figure className="my-6 overflow-hidden rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewCover} alt={draft.coverAlt} className="max-h-80 w-full object-cover" />
          </figure>}<p className="mt-4 text-xs text-text-dim">By {draft.author}</p><BlogContent document={previewDocument} className="mt-6" /></article></div> : <EditorContent editor={editor} />}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p aria-live="polite" className="text-sm text-text-muted">{message}</p><div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => void save('save')} className="rounded-full border border-white/15 px-4 py-2.5 text-sm hover:border-white/30 disabled:opacity-50">Save draft</button><button disabled={busy || !draft.publishAt} onClick={() => void save('schedule')} className="rounded-full border border-white/15 px-4 py-2.5 text-sm hover:border-white/30 disabled:opacity-50">Schedule (UTC)</button><button disabled={busy} onClick={() => void save('publish')} className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-black disabled:opacity-50">Publish now</button>{draft.id && <button disabled={busy} onClick={() => void save('unpublish')} className="rounded-full border border-red-400/25 px-4 py-2.5 text-sm text-red-200 hover:border-red-400/50 disabled:opacity-50">Unpublish</button>}</div></div>
        {draft.id && <section className="mt-8 border-t border-white/10 pt-5"><h2 className="text-sm font-semibold">Publishing history</h2><div className="mt-3 space-y-2">{history.length ? history.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-white/[.025] px-3 py-2.5 text-xs"><span className="text-white/80">{item.action.replaceAll('_', ' ')} · {item.title}</span><span className="text-text-dim">{item.at ? new Date(item.at).toLocaleString() : 'Time unavailable'} · {item.actor.slice(0, 6)}…{item.actor.slice(-4)}</span></div>) : <p className="text-xs text-text-dim">Loading publishing history…</p>}</div></section>}
        <p className="mt-4 text-xs leading-5 text-text-dim">Content supports headings, lists, links, and uploaded images. Arbitrary HTML and embeds are not accepted.</p>
      </section>
    </div>
  </main>;
}

function Tool({ children, onClick, active }: { children: React.ReactNode; onClick: () => void; active?: boolean }) { return <button type="button" onClick={onClick} className={`rounded-lg border px-3 py-2 text-xs ${active ? 'border-brand/40 bg-brand/10 text-brand' : 'border-white/10 text-text-muted hover:text-white'}`}>{children}</button>; }
