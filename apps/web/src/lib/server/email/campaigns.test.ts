import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { recordActivity } from '../activity/ingest';
import { audience, getCampaign, listCampaigns, parseCampaignInput, runAutomations, runCampaign, saveCampaign, sendRef, setEnabled, trackedUrl, type Sender } from './campaigns';

const NOW = Date.now();
const D = 86_400_000;
const w = (c: string) => '0x' + c.repeat(40);
const [A, B, C, E, R] = ['a', 'b', 'c', 'e', '7'].map(w);
const OP = w('f');

const content = { title: 'Hello', intro: 'Intro text', items: [{ title: 'One', body: 'First' }], ctaLabel: 'Go', ctaUrl: 'https://www.perpsxdex.xyz/markets' };

async function subscribe(db: Db, address: string, opts: { product?: boolean; verifiedDaysAgo?: number | null } = {}) {
  const verified = opts.verifiedDaysAgo === null ? null : new Date(NOW - (opts.verifiedDaysAgo ?? 3) * D);
  await db.query(
    'insert into email_subscriptions (address, email, verified_at, prefs) values ($1, $2, $3, $4::jsonb)',
    [address, `${address.slice(2, 6)}@example.com`, verified, JSON.stringify({ priceAlerts: true, liquidation: true, product: opts.product ?? true })]);
}

function fakeSender(fail: Set<string> = new Set()): Sender & { sent: string[] } {
  const sent: string[] = [];
  const fn = (async (to: { address: string }) => {
    if (fail.has(to.address)) throw new Error('resend down');
    sent.push(to.address);
  }) as unknown as Sender & { sent: string[] };
  fn.sent = sent;
  return fn;
}

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => {
  await resetTestDb(db);
  // A: traded 10 days ago (inactive). B: never traded. C: first fill 2 hours ago. E: opted out. R: restricted.
  await subscribe(db, A); await subscribe(db, B); await subscribe(db, C);
  await subscribe(db, E, { product: false }); await subscribe(db, R);
  await subscribe(db, w('9'), { verifiedDaysAgo: null }); // unconfirmed
  await recordActivity(db, A, true, [{ type: 'order_filled', ref: 'a1', at: NOW - 10 * D }], NOW - 10 * D);
  await recordActivity(db, C, true, [{ type: 'order_filled', ref: 'c1', at: NOW - 2 * 3_600_000 }], NOW);
  await recordActivity(db, B, true, [{ type: 'deposit', ref: 'b1', notionalUsd: 50, at: NOW - 3_600_000 }], NOW);
  await db.query("insert into wallet_bans (address, reason, banned_by) values ($1, 'abuse', $2)", [R, OP]);
});

describe('segments', () => {
  it('only reach confirmed, opted-in, unrestricted wallets', async () => {
    expect((await audience(db, 'all')).map((p) => p.address)).toEqual([A, B, C]);
  });

  it('select by behaviour', async () => {
    const of = async (s: Parameters<typeof audience>[1]) => (await audience(db, s)).map((p) => p.address);
    expect(await of('never_traded')).toEqual([B]);
    expect(await of('deposited_no_trade')).toEqual([B]);
    expect(await of('first_fill_24h')).toEqual([C]);
    expect(await of('inactive_7d')).toEqual([A]);
    expect(await of('active_7d')).toEqual([B, C]);
  });
});

describe('sending', () => {
  it('sends a broadcast once per wallet, however often it runs', async () => {
    const id = await saveCampaign(db, OP, null, { name: 'Launch', kind: 'broadcast', segment: 'all', content });
    const send = fakeSender();
    expect(await runCampaign(db, await getCampaign(db, id), send, { now: NOW })).toMatchObject({ audience: 3, sent: 3, failed: 0 });
    expect(await runCampaign(db, await getCampaign(db, id), send, { now: NOW + 10 * D })).toMatchObject({ sent: 0, skipped: 3 });
    expect(send.sent).toEqual([A, B, C]);
    expect(await getCampaign(db, id)).toMatchObject({ sentTotal: 3 });
  });

  it('never sends two marketing emails to one wallet within the frequency cap', async () => {
    const one = await saveCampaign(db, OP, null, { name: 'One', kind: 'broadcast', segment: 'all', content });
    const two = await saveCampaign(db, OP, null, { name: 'Two', kind: 'broadcast', segment: 'all', content });
    const send = fakeSender();
    await runCampaign(db, await getCampaign(db, one), send, { now: NOW });
    expect(await runCampaign(db, await getCampaign(db, two), send, { now: NOW + D })).toMatchObject({ sent: 0, skipped: 3 });
    expect(await runCampaign(db, await getCampaign(db, two), send, { now: NOW + 4 * D })).toMatchObject({ sent: 3 });
  });

  it('repeats an automated campaign only after its repeat window', async () => {
    const id = await saveCampaign(db, OP, null, { name: 'Winback', kind: 'automated', segment: 'inactive_7d', content, repeatDays: 30 });
    const c = await getCampaign(db, id);
    const send = fakeSender();
    expect((await runCampaign(db, c, send, { now: NOW })).sent).toBe(1);
    expect((await runCampaign(db, c, send, { now: NOW + 5 * D })).sent).toBe(0);
    expect(sendRef(c, NOW)).not.toBe(sendRef(c, NOW + 31 * D));
    expect((await runCampaign(db, c, send, { now: NOW + 31 * D })).sent).toBe(1);
  });

  it('releases a failed send so the next run retries it', async () => {
    const id = await saveCampaign(db, OP, null, { name: 'Launch', kind: 'broadcast', segment: 'all', content });
    expect(await runCampaign(db, await getCampaign(db, id), fakeSender(new Set([B])), { now: NOW })).toMatchObject({ sent: 2, failed: 1 });
    const retry = fakeSender();
    expect(await runCampaign(db, await getCampaign(db, id), retry, { now: NOW + 4 * D })).toMatchObject({ sent: 1 });
    expect(retry.sent).toEqual([B]);
  });

  it('runs only enabled automated campaigns', async () => {
    const send = fakeSender();
    expect(await runAutomations(db, send, { now: NOW })).toEqual([]);
    const seeded = await listCampaigns(db);
    expect(seeded).toEqual([]); // reset removes the seeded rows; see the migration test below
    const id = await saveCampaign(db, OP, null, { name: 'Welcome', kind: 'automated', segment: 'never_traded', content });
    await setEnabled(db, id, true);
    expect(await runAutomations(db, send, { now: NOW })).toMatchObject([{ campaignId: id, sent: 1 }]);
    await expect(setEnabled(db, await saveCampaign(db, OP, null, { name: 'B', kind: 'broadcast', segment: 'all', content }), true)).rejects.toMatchObject({ code: 'only_automated_can_be_enabled' });
  });
});

describe('input', () => {
  it('validates and confines links to PerpsX', () => {
    expect(() => parseCampaignInput({ name: '', kind: 'broadcast', segment: 'all', content })).toThrow();
    expect(() => parseCampaignInput({ name: 'x', kind: 'spam', segment: 'all', content })).toThrow();
    expect(() => parseCampaignInput({ name: 'x', kind: 'broadcast', segment: 'everyone', content })).toThrow();
    expect(() => parseCampaignInput({ name: 'x', kind: 'automated', segment: 'all', content, repeatDays: 2 })).toThrow();
    expect(parseCampaignInput({ name: 'x', kind: 'broadcast', segment: 'all', content: { ...content, ctaUrl: 'https://evil.example/phish' } }).content.ctaUrl).toBe('https://www.perpsxdex.xyz/');
    expect(trackedUrl('https://www.perpsxdex.xyz/markets', 7)).toBe('https://www.perpsxdex.xyz/markets?utm_source=email&utm_medium=campaign&utm_campaign=c7');
  });
});

describe('seeded campaigns', () => {
  it('ship three disabled automated campaigns', async () => {
    const { PGlite } = await import('@electric-sql/pglite');
    const { wrapPglite } = await import('../rewards/pglite');
    const { runMigrations } = await import('../rewards/migrations');
    const fresh = wrapPglite(new PGlite());
    await runMigrations(fresh);
    const rows = await fresh.query<{ segment: string; enabled: boolean; kind: string }>('select segment, enabled, kind from campaigns order by id');
    expect(rows).toEqual([
      { segment: 'never_traded', enabled: false, kind: 'automated' },
      { segment: 'first_fill_24h', enabled: false, kind: 'automated' },
      { segment: 'inactive_7d', enabled: false, kind: 'automated' },
    ]);
  }, 60_000);
});
