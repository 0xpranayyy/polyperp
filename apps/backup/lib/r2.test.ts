import { describe, expect, it } from 'vitest';
import { parseListPage, r2Store } from './r2';
import { authorized, safeMessage } from './run';

const cfg = { accountId: 'acct', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-example', bucket: 'perpsx-db-backups' };

/** A tiny fake of the S3 API: PUT, GET and paged ListObjectsV2. */
function fakeS3(pageSize = 2) {
  const objects = new Map<string, string>();
  const requests: Request[] = [];
  const fetcher = (async (input: Request | string | URL) => {
    const req = input instanceof Request ? input : new Request(input);
    requests.push(req);
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname.replace(/^\/perpsx-db-backups\/?/, ''));
    if (req.method === 'PUT') { objects.set(path, await req.text()); return new Response(null, { status: 200 }); }
    if (url.searchParams.get('list-type') === '2') {
      const all = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix') ?? '')).sort();
      const start = Number(url.searchParams.get('continuation-token') ?? 0);
      const page = all.slice(start, start + pageSize);
      const more = start + pageSize < all.length;
      const xml = `<ListBucketResult>${page.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key></Contents>`).join('')}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + pageSize}</NextContinuationToken>` : ''}</ListBucketResult>`;
      return new Response(xml, { status: 200 });
    }
    const body = objects.get(path);
    return body == null ? new Response('NoSuchKey', { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;
  return { objects, requests, fetcher };
}

describe('R2 store', () => {
  it('puts, gets and lists across pages, with signed requests', async () => {
    const s3 = fakeS3();
    const store = r2Store(cfg, s3.fetcher);
    for (const k of ['daily/a/x.json', 'daily/a/manifest.json', 'daily/b/x&y.json', 'other/z.json']) await store.put(k, `body:${k}`, 'application/json');
    expect(await store.get('daily/a/manifest.json')).toBe('body:daily/a/manifest.json');
    expect(await store.get('daily/missing.json')).toBeNull();
    expect((await store.list('daily/')).sort()).toEqual(['daily/a/manifest.json', 'daily/a/x.json', 'daily/b/x&y.json']);
    expect(s3.requests[0].url).toBe('https://acct.r2.cloudflarestorage.com/perpsx-db-backups/daily/a/x.json');
    expect(s3.requests[0].headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request/);
  });

  it('reports a failed upload instead of carrying on', async () => {
    const store = r2Store(cfg, (async () => new Response('AccessDenied', { status: 403 })) as typeof fetch);
    await expect(store.put('daily/a.json', '{}', 'application/json')).rejects.toThrow(/403/);
  });

  it('parses a final list page', () => {
    expect(parseListPage('<Contents><Key>a&amp;b</Key></Contents><IsTruncated>false</IsTruncated>')).toEqual({ keys: ['a&b'], next: null });
  });
});

describe('cron guard', () => {
  const secret = 'x'.repeat(48);
  const req = (auth?: string) => new Request('https://example.test/api/backup', { headers: auth ? { authorization: auth } : {} });

  it('accepts only the exact bearer secret', () => {
    expect(authorized(req(`Bearer ${secret}`), secret)).toBe(true);
    expect(authorized(req(`Bearer ${secret}x`), secret)).toBe(false);
    expect(authorized(req(), secret)).toBe(false);
  });

  it('refuses everything when the secret is missing or short', () => {
    expect(authorized(req('Bearer '), '')).toBe(false);
    expect(authorized(req('Bearer short'), 'short')).toBe(false);
  });

  it('keeps connection strings and keys out of error text', () => {
    expect(safeMessage(new Error('connect failed postgres://u:p@host/db?sslmode=require'))).toBe('connect failed [database url]');
    expect(safeMessage('bad token=abc123 here')).toBe('bad token=[hidden] here');
  });
});
