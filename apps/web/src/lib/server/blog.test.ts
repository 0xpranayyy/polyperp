import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { blogMediaConfig, BlogError, listPublishedPosts, listStudioPosts, saveBlogPost, uploadBlogImage } from './blog';

const ACTOR = '0x' + 'a'.repeat(40);
const MEDIA = 'https://media.perpsx.test';
const now = new Date('2026-10-28T12:00:00.000Z');
let db: Db;

function post(action: string, extra: Record<string, unknown> = {}) {
  return { action, title: 'A useful update', slug: 'useful-update', summary: 'A concise article summary.', category: 'product-updates', author: 'PerpsX Team', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] }, coverImage: null, coverAlt: '', publishAt: null, ...extra };
}

describe('blog publishing lifecycle', () => {
  beforeAll(async () => { process.env.R2_MEDIA_PUBLIC_BASE_URL = MEDIA; db = await createTestDb(); }, 60_000);
  afterAll(() => { delete process.env.R2_MEDIA_PUBLIC_BASE_URL; });
  beforeEach(async () => { await resetTestDb(db); });

  it('keeps drafts private, publishes now, unpublishes without deleting history', async () => {
    const saved = await saveBlogPost(db, ACTOR, post('save'), now);
    expect(saved.status).toBe('draft');
    expect(await listPublishedPosts(db, null, now)).toEqual([]);
    const published = await saveBlogPost(db, ACTOR, post('publish', { id: saved.id }), now);
    expect(published.status).toBe('published');
    expect((await listPublishedPosts(db, null, now)).map((p) => p.slug)).toEqual(['useful-update']);
    await saveBlogPost(db, ACTOR, { action: 'unpublish', id: saved.id }, now);
    expect(await listPublishedPosts(db, null, now)).toEqual([]);
    expect((await listStudioPosts(db, now))[0].status).toBe('draft');
    await expect(db.query('delete from blog_posts where id=$1', [saved.id])).rejects.toThrow(/retained/);
    const history = await db.query<{ action: string }>('select action from blog_post_history where post_id=$1 order by id', [saved.id]);
    expect(history.map((row) => row.action)).toEqual(['created', 'published', 'unpublished']);
  });

  it('makes scheduled articles visible only at their UTC publication instant', async () => {
    const at = '2026-10-28T12:00:01.000Z';
    const scheduled = await saveBlogPost(db, ACTOR, post('schedule', { publishAt: at }), now);
    expect(scheduled.status).toBe('scheduled');
    expect(await listPublishedPosts(db, null, now)).toHaveLength(0);
    expect(await listPublishedPosts(db, null, new Date(at))).toHaveLength(1);
  });

  it('rejects slug conflicts and invalid content without overwriting records', async () => {
    const original = await saveBlogPost(db, ACTOR, post('publish'), now);
    await expect(saveBlogPost(db, ACTOR, post('publish', { slug: 'useful-update' }), now)).rejects.toMatchObject({ code: 'slug_conflict' });
    await expect(saveBlogPost(db, ACTOR, post('publish', { id: original.id, content: { type: 'doc', content: [{ type: 'html' }] } }), now)).rejects.toBeInstanceOf(BlogError);
    expect((await listPublishedPosts(db, null, now))[0].title).toBe('A useful update');
  });
});

describe('dedicated article media configuration', () => {
  it('does not accept backup bucket credentials as media configuration', () => {
    expect(() => blogMediaConfig({
      R2_ACCOUNT_ID: 'backup-account', R2_ACCESS_KEY_ID: 'backup-key', R2_SECRET_ACCESS_KEY: 'backup-secret', R2_BUCKET: 'perpsx-backups',
    } as unknown as NodeJS.ProcessEnv)).toThrowError(BlogError);
  });

  it('rejects invalid signatures and oversize content before attempting upload', async () => {
    const env = { R2_MEDIA_ACCOUNT_ID: 'a'.repeat(32), R2_MEDIA_ACCESS_KEY_ID: 'key', R2_MEDIA_SECRET_ACCESS_KEY: 'secret', R2_MEDIA_BUCKET: 'perpsx-articles', R2_MEDIA_PUBLIC_BASE_URL: MEDIA } as unknown as NodeJS.ProcessEnv;
    await expect(uploadBlogImage(env, 'image/svg+xml', new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: 'unsupported_image_type' });
    await expect(uploadBlogImage(env, 'image/png', new Uint8Array(4 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: 'invalid_image_size' });
    await expect(uploadBlogImage(env, 'image/png', new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: 'unsupported_image_type' });
  });

  it('reports upstream storage failure without exposing storage credentials', async () => {
    const env = { R2_MEDIA_ACCOUNT_ID: 'a'.repeat(32), R2_MEDIA_ACCESS_KEY_ID: 'private-key-id', R2_MEDIA_SECRET_ACCESS_KEY: 'private-secret', R2_MEDIA_BUCKET: 'perpsx-articles', R2_MEDIA_PUBLIC_BASE_URL: MEDIA } as unknown as NodeJS.ProcessEnv;
    const fetchMock = vi.fn().mockResolvedValue(new Response('denied', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(uploadBlogImage(env, 'image/png', png)).rejects.toMatchObject({ code: 'media_upload_failed', status: 502 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('private-secret');
  });

  afterEach(() => vi.unstubAllGlobals());
});
