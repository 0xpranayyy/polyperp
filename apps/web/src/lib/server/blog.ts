import 'server-only';
import { AwsV4Signer } from 'aws4fetch';
import { APP_URL } from '@/lib/brand';
import type { Db } from './rewards/db';
import { BlogContentError, sanitizeBlogDocument, validateCoverImage, type BlogRichDocument } from '@/lib/blog-content';

export const BLOG_CATEGORIES = [
  { id: 'product-updates', label: 'Product updates' },
  { id: 'engineering', label: 'Engineering' },
  { id: 'guides', label: 'Guides' },
  { id: 'company', label: 'Company' },
] as const;
export type BlogCategory = (typeof BLOG_CATEGORIES)[number]['id'];
export type BlogStatus = 'draft' | 'scheduled' | 'published';
export type BlogAction = 'save' | 'schedule' | 'publish' | 'unpublish';

export interface BlogPostInput {
  id?: number;
  action: BlogAction;
  title: string;
  slug: string;
  summary: string;
  category: BlogCategory;
  content: BlogRichDocument;
  coverImage: string | null;
  coverAlt: string;
  author: string;
  seoTitle: string | null;
  seoDescription: string | null;
  publishAt: string | null;
}

export interface BlogPost extends Omit<BlogPostInput, 'action' | 'content'> {
  content: BlogRichDocument;
  status: BlogStatus;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export class BlogError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}

const ACTIONS: BlogAction[] = ['save', 'schedule', 'publish', 'unpublish'];
const CATEGORY_IDS = new Set<string>(BLOG_CATEGORIES.map((category) => category.id));

function mediaBase(env: NodeJS.ProcessEnv = process.env): string {
  // Keep text-only publishing available before the dedicated media bucket is
  // configured. This fallback cannot match an uploaded R2 URL.
  const raw = env.R2_MEDIA_PUBLIC_BASE_URL?.trim() || `${APP_URL}/blog-media`;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('unsafe');
    return url.toString().replace(/\/$/, '');
  } catch { throw new BlogError('media_not_configured', 503); }
}

function iso(value: unknown): string | null {
  return value == null ? null : new Date(value as string | Date).toISOString();
}

function mapPost(row: Record<string, unknown>, publicMediaBase: string): BlogPost {
  let content: BlogRichDocument;
  try { content = sanitizeBlogDocument(row.content, publicMediaBase); }
  catch { throw new BlogError('invalid_stored_content', 500); }
  let coverImage: string | null;
  try { coverImage = validateCoverImage(row.cover_image, publicMediaBase); }
  catch { throw new BlogError('invalid_stored_content', 500); }
  const category = String(row.category) as BlogCategory;
  if (!CATEGORY_IDS.has(category)) throw new BlogError('invalid_stored_content', 500);
  return {
    id: Number(row.id), slug: String(row.slug), title: String(row.title), summary: String(row.summary), category,
    content, coverImage, coverAlt: String(row.cover_alt ?? ''), author: String(row.author),
    seoTitle: row.seo_title == null ? null : String(row.seo_title),
    seoDescription: row.seo_description == null ? null : String(row.seo_description),
    publishAt: iso(row.published_at), status: row.status as BlogStatus,
    createdBy: String(row.created_by), createdAt: iso(row.created_at)!, updatedBy: String(row.updated_by), updatedAt: iso(row.updated_at)!,
  };
}

function nullableText(value: unknown, field: string, max: number): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > max || /[\u0000]/.test(value)) throw new BlogError(`invalid_${field}`);
  return value.trim() || null;
}

function parsePublishTime(value: unknown, required: boolean): string | null {
  if (value == null || value === '') {
    if (required) throw new BlogError('invalid_publish_at');
    return null;
  }
  if (typeof value !== 'string' || !value.endsWith('Z')) throw new BlogError('invalid_publish_at');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new BlogError('invalid_publish_at');
  return date.toISOString();
}

export function parseBlogPostInput(raw: Record<string, unknown>, publicMediaBase = mediaBase(), now = new Date()): BlogPostInput {
  if (typeof raw.action !== 'string' || !ACTIONS.includes(raw.action as BlogAction)) throw new BlogError('invalid_action');
  const action = raw.action as BlogAction;
  let id: number | undefined;
  if (raw.id != null) {
    id = Number(raw.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new BlogError('invalid_id');
  }
  if (action === 'unpublish') {
    if (!id) throw new BlogError('invalid_id');
    return { id, action, title: '', slug: '', summary: '', category: 'product-updates', content: { type: 'doc', content: [] }, coverImage: null, coverAlt: '', author: 'PerpsX Team', seoTitle: null, seoDescription: null, publishAt: null };
  }

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const slug = typeof raw.slug === 'string' ? raw.slug.trim().toLowerCase() : '';
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  if (title.length < 1 || title.length > 140) throw new BlogError('invalid_title');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) throw new BlogError('invalid_slug');
  if (summary.length < 1 || summary.length > 400) throw new BlogError('invalid_summary');
  if (typeof raw.category !== 'string' || !CATEGORY_IDS.has(raw.category)) throw new BlogError('invalid_category');
  const author = typeof raw.author === 'string' ? raw.author.trim() : 'PerpsX Team';
  if (author.length < 1 || author.length > 80 || /[<>\r\n]/.test(author)) throw new BlogError('invalid_author');
  let coverImage: string | null;
  let content: BlogRichDocument;
  try {
    coverImage = validateCoverImage(raw.coverImage, publicMediaBase);
    content = sanitizeBlogDocument(raw.content, publicMediaBase);
  } catch (error) {
    if (error instanceof BlogContentError) throw new BlogError(error.code);
    throw error;
  }
  const coverAlt = typeof raw.coverAlt === 'string' ? raw.coverAlt.trim().slice(0, 300) : '';
  if (coverImage && !coverAlt) throw new BlogError('cover_alt_required');
  if (JSON.stringify(content).length > 180_000) throw new BlogError('content_too_large', 413);
  const publishAt = parsePublishTime(raw.publishAt, action === 'schedule');
  if (action === 'schedule' && (!publishAt || new Date(publishAt) <= now)) throw new BlogError('schedule_must_be_future');
  if (action === 'publish' && publishAt && new Date(publishAt) > now) throw new BlogError('use_schedule_action');
  const seoTitle = nullableText(raw.seoTitle, 'seo_title', 70);
  const seoDescription = nullableText(raw.seoDescription, 'seo_description', 170);
  return {
    ...(id ? { id } : {}), action, title, slug, summary, category: raw.category as BlogCategory,
    content, coverImage, coverAlt, author: author || 'PerpsX Team', seoTitle, seoDescription,
    publishAt: action === 'publish' ? now.toISOString() : publishAt,
  };
}

function historySnapshot(post: BlogPost): Record<string, unknown> {
  return {
    slug: post.slug, title: post.title, summary: post.summary, category: post.category, content: post.content,
    coverImage: post.coverImage, coverAlt: post.coverAlt, author: post.author, seoTitle: post.seoTitle,
    seoDescription: post.seoDescription, status: post.status, publishAt: post.publishAt,
  };
}

export async function saveBlogPost(db: Db, actor: string, raw: Record<string, unknown>, now = new Date()): Promise<BlogPost> {
  const config = mediaBase();
  const input = parseBlogPostInput(raw, config, now);
  return db.tx(async (tx) => {
    let existing: Record<string, unknown> | undefined;
    if (input.id) {
      [existing] = await tx.query<Record<string, unknown>>('select * from blog_posts where id=$1 for update', [input.id]);
      if (!existing) throw new BlogError('not_found', 404);
    }

    if (input.action === 'unpublish') {
      const [row] = await tx.query<Record<string, unknown>>(
        `update blog_posts set status='draft',published_at=null,updated_by=$2,updated_at=now() where id=$1 returning *`, [input.id, actor]);
      const post = mapPost(row, config);
      await tx.query('insert into blog_post_history (post_id,actor,action,snapshot) values ($1,$2,\'unpublished\',$3::jsonb)',
        [post.id, actor, JSON.stringify({ previous: existing, current: historySnapshot(post) })]);
      return post;
    }

    const previousStatus = existing?.status as BlogStatus | undefined;
    const status: BlogStatus = input.action === 'publish' ? 'published'
      : input.action === 'schedule' ? 'scheduled'
        : previousStatus === 'published' || previousStatus === 'scheduled' ? previousStatus : 'draft';
    const publishAt = input.action === 'publish' ? now.toISOString()
      : input.action === 'schedule' ? input.publishAt
        : status === 'published' || status === 'scheduled' ? iso(existing?.published_at) : null;

    let row: Record<string, unknown>;
    try {
      if (input.id) {
        [row] = await tx.query<Record<string, unknown>>(
          `update blog_posts set slug=$2,title=$3,summary=$4,category=$5,content=$6::jsonb,cover_image=$7,cover_alt=$8,
            author=$9,seo_title=$10,seo_description=$11,status=$12,published_at=$13,updated_by=$14,updated_at=now()
           where id=$1 returning *`,
          [input.id, input.slug, input.title, input.summary, input.category, JSON.stringify(input.content), input.coverImage,
            input.coverAlt, input.author, input.seoTitle, input.seoDescription, status, publishAt, actor]);
      } else {
        [row] = await tx.query<Record<string, unknown>>(
          `insert into blog_posts (slug,title,summary,category,content,cover_image,cover_alt,author,seo_title,seo_description,status,published_at,created_by,updated_by)
           values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$13) returning *`,
          [input.slug, input.title, input.summary, input.category, JSON.stringify(input.content), input.coverImage, input.coverAlt,
            input.author, input.seoTitle, input.seoDescription, status, publishAt, actor]);
      }
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505') throw new BlogError('slug_conflict', 409);
      throw error;
    }
    const post = mapPost(row, config);
    const action = input.action === 'publish' ? 'published' : input.action === 'schedule' ? 'scheduled' : existing ? 'saved' : 'created';
    await tx.query('insert into blog_post_history (post_id,actor,action,snapshot) values ($1,$2,$3,$4::jsonb)',
      [post.id, actor, action, JSON.stringify({ previous: existing ?? null, current: historySnapshot(post) })]);
    return post;
  });
}

export async function listStudioPosts(db: Db, now = new Date()): Promise<BlogPost[]> {
  const rows = await db.query<Record<string, unknown>>('select * from blog_posts order by updated_at desc,id desc limit 100');
  const base = mediaBase();
  return rows.map((row) => {
    const post = mapPost(row, base);
    if (post.status === 'scheduled' && post.publishAt && new Date(post.publishAt) <= now) post.status = 'published';
    return post;
  });
}

export async function listBlogHistory(db: Db, postId: number) {
  const rows = await db.query<Record<string, unknown>>(
    `select id,actor,action,snapshot,at from blog_post_history where post_id=$1 order by at desc,id desc limit 100`, [postId]);
  return rows.map((row) => {
    const snapshot = row.snapshot && typeof row.snapshot === 'object' ? row.snapshot as Record<string, unknown> : {};
    const current = snapshot.current && typeof snapshot.current === 'object' ? snapshot.current as Record<string, unknown> : {};
    return { id: Number(row.id), actor: String(row.actor), action: String(row.action), at: iso(row.at), title: String(current.title ?? 'Article change'), status: String(current.status ?? '') };
  });
}

export async function listPublishedPosts(db: Db, category?: string | null, now = new Date()): Promise<BlogPost[]> {
  if (category && !CATEGORY_IDS.has(category)) return [];
  const rows = await db.query<Record<string, unknown>>(
    `select * from blog_posts where status in ('published','scheduled') and published_at <= $1
      and ($2::text is null or category=$2) order by published_at desc,id desc limit 100`, [now, category ?? null]);
  const base = mediaBase();
  return rows.map((row) => mapPost(row, base));
}

export async function getPublishedPost(db: Db, slug: string, now = new Date()): Promise<BlogPost | null> {
  const [row] = await db.query<Record<string, unknown>>(
    `select * from blog_posts where slug=$1 and status in ('published','scheduled') and published_at <= $2 limit 1`, [slug, now]);
  return row ? mapPost(row, mediaBase()) : null;
}

/** Sitemap needs every published slug (up to the standard 50k URL limit). */
export async function listPublishedSlugs(db: Db, now = new Date()): Promise<string[]> {
  const rows = await db.query<{ slug: string }>(
    `select slug from blog_posts where status in ('published','scheduled') and published_at <= $1
     order by published_at desc,id desc limit 50000`, [now]);
  return rows.map((row) => row.slug);
}

export interface BlogMediaConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBase: string;
}

export function blogMediaConfig(env: NodeJS.ProcessEnv = process.env): BlogMediaConfig {
  const config = {
    accountId: env.R2_MEDIA_ACCOUNT_ID?.trim() ?? '',
    accessKeyId: env.R2_MEDIA_ACCESS_KEY_ID?.trim() ?? '',
    secretAccessKey: env.R2_MEDIA_SECRET_ACCESS_KEY?.trim() ?? '',
    bucket: env.R2_MEDIA_BUCKET?.trim() ?? '',
    publicBase: env.R2_MEDIA_PUBLIC_BASE_URL?.trim().replace(/\/$/, '') ?? '',
  };
  if (Object.values(config).some((value) => !value)) throw new BlogError('media_not_configured', 503);
  if (!/^[a-f0-9]{32}$/i.test(config.accountId)) throw new BlogError('media_not_configured', 503);
  if (!/^[a-z0-9-]{3,63}$/.test(config.bucket)) throw new BlogError('media_not_configured', 503);
  try {
    const url = new URL(config.publicBase);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('unsafe');
  } catch { throw new BlogError('media_not_configured', 503); }
  return config;
}

export const BLOG_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;
export type BlogImageType = keyof typeof BLOG_IMAGE_TYPES;

export async function createBlogImageUpload(env: NodeJS.ProcessEnv = process.env, imageType: string, size: number) {
  const config = blogMediaConfig(env);
  if (!(imageType in BLOG_IMAGE_TYPES)) throw new BlogError('unsupported_image_type');
  if (!Number.isSafeInteger(size) || size < 1 || size > 4 * 1024 * 1024) throw new BlogError('invalid_image_size', 413);
  const key = `blog/${crypto.randomUUID()}.${BLOG_IMAGE_TYPES[imageType as BlogImageType]}`;
  const url = new URL(`https://${config.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(config.bucket)}/${key}`);
  url.searchParams.set('X-Amz-Expires', '300');
  const signer = new AwsV4Signer({
    method: 'PUT', url: url.toString(), headers: { 'content-type': imageType },
    accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey,
    service: 's3', region: 'auto', signQuery: true, allHeaders: true,
  });
  const signed = await signer.sign();
  return {
    uploadUrl: signed.url.toString(),
    publicUrl: `${config.publicBase}/${key}`,
    contentType: imageType,
  };
}

/** Upload through the authenticated server so size and file signatures are enforced. */
export async function uploadBlogImage(env: NodeJS.ProcessEnv, imageType: string, bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength < 1 || bytes.byteLength > 4 * 1024 * 1024) throw new BlogError('invalid_image_size', 413);
  const signatureOk = imageType === 'image/png'
    ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    : imageType === 'image/jpeg'
      ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : imageType === 'image/webp'
        ? Buffer.from(bytes.subarray(0, 12)).toString('ascii').slice(0, 4) === 'RIFF' && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP'
        : false;
  if (!signatureOk) throw new BlogError('unsupported_image_type');
  const upload = await createBlogImageUpload(env, imageType, bytes.byteLength);
  const response = await fetch(upload.uploadUrl, {
    method: 'PUT', headers: { 'content-type': imageType }, body: Buffer.from(bytes),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!response?.ok) throw new BlogError('media_upload_failed', 502);
  return upload.publicUrl;
}
