import { AwsClient } from 'aws4fetch';
import type { BackupStore } from '../../web/src/lib/server/rewards/backup';

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

const encodeKey = (key: string) => key.split('/').map(encodeURIComponent).join('/');
const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Parse one ListObjectsV2 page. */
export function parseListPage(xml: string): { keys: string[]; next: string | null } {
  const keys = [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((m) => xmlText(m[1]));
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const token = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];
  return { keys, next: truncated && token ? xmlText(token) : null };
}

/** Cloudflare R2 through its S3 API. The bucket's lock rule makes written objects undeletable. */
export function r2Store(cfg: R2Config, fetcher: typeof fetch = fetch): BackupStore {
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: 's3', region: 'auto' });
  const base = `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.bucket)}`;
  const send = async (url: string, init: RequestInit = {}) => fetcher(await client.sign(url, init));

  return {
    async put(key, body, contentType) {
      const res = await send(`${base}/${encodeKey(key)}`, { method: 'PUT', body, headers: { 'content-type': contentType } });
      if (!res.ok) throw new Error(`R2 put ${key} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    },
    async get(key) {
      const res = await send(`${base}/${encodeKey(key)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2 get ${key} failed: ${res.status}`);
      return res.text();
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      do {
        const q = new URLSearchParams({ 'list-type': '2', prefix });
        if (token) q.set('continuation-token', token);
        const res = await send(`${base}?${q}`);
        if (!res.ok) throw new Error(`R2 list ${prefix} failed: ${res.status}`);
        const page = parseListPage(await res.text());
        keys.push(...page.keys);
        token = page.next;
      } while (token);
      return keys;
    },
  };
}

export function r2FromEnv(env: NodeJS.ProcessEnv = process.env): BackupStore {
  const cfg = {
    accountId: env.R2_ACCOUNT_ID?.trim() ?? '',
    accessKeyId: env.R2_ACCESS_KEY_ID?.trim() ?? '',
    secretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim() ?? '',
    bucket: env.R2_BUCKET?.trim() ?? '',
  };
  const missing = Object.entries(cfg).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`R2 is not configured (${missing.join(', ')})`);
  return r2Store(cfg);
}
