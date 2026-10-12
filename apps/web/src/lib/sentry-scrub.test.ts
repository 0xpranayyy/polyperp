import { describe, expect, it } from 'vitest';
import type { ErrorEvent } from '@sentry/nextjs';
import { scrubBreadcrumb, scrubServerEvent, scrubText } from './sentry-scrub';

const ADDR = '0x' + 'aB'.repeat(20);

describe('Sentry scrubbing', () => {
  it('masks addresses, emails, credential URLs and long tokens', () => {
    expect(scrubText(`wallet ${ADDR} failed for alice@example.com`)).toBe('wallet [wallet address] failed for [email]');
    expect(scrubText('connect postgres://user:pa55@ep-x.neon.tech/neondb?sslmode=require')).toBe('connect [credential url]');
    expect(scrubText('Bearer abcdefghijklmnopqrstuvwxyz0123456789XYZ')).toBe('[redacted]');
    expect(scrubText('order 42 rejected')).toBe('order 42 rejected');
  });

  it('drops request bodies, headers, cookies, query strings and the user', () => {
    const event = {
      message: `boom ${ADDR}`,
      user: { ip_address: '1.2.3.4', id: ADDR },
      server_name: 'host-1',
      request: { method: 'POST', url: `https://www.perpsxdex.xyz/api/admin/users/${ADDR}?token=secret`, data: '{"email":"a@b.co"}', cookies: { px: 'x' }, headers: { authorization: 'Bearer x', cookie: 'y' }, query_string: 'token=secret' },
      exception: { values: [{ type: 'Error', value: `bad ${ADDR}`, stacktrace: { frames: [{ vars: { secret: 'x' }, context_line: `const a = '${ADDR}'` }] } }] },
      extra: { body: { email: 'a@b.co' }, note: `x ${ADDR}` },
      breadcrumbs: [{ category: 'fetch', data: { url: `https://api.x.com/v1?address=${ADDR}`, method: 'GET', body: 'secret' } }],
    } as unknown as ErrorEvent;
    const out = scrubServerEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.server_name).toBeUndefined();
    expect(out.request).toEqual({ method: 'POST', url: 'https://www.perpsxdex.xyz/api/admin/users/[wallet address]' });
    expect(out.message).toBe('boom [wallet address]');
    expect(out.exception!.values![0].value).toBe('bad [wallet address]');
    expect(out.exception!.values![0].stacktrace!.frames![0]).toEqual({ context_line: "const a = '[wallet address]'", pre_context: undefined, post_context: undefined });
    expect(out.extra).toEqual({ body: '[removed]', note: 'x [wallet address]' });
    expect(out.breadcrumbs).toEqual([{ category: 'fetch', data: { url: 'https://api.x.com/v1', method: 'GET' } }]);
    expect(JSON.stringify(out)).not.toMatch(/0x[aAbB]{40}|a@b\.co|secret|1\.2\.3\.4/);
  });

  it('keeps breadcrumbs without data intact', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'hi' })).toEqual({ category: 'console', message: 'hi' });
  });
});
