import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { incrementEvent } from './events';
import { fillDays, growthMetrics } from './metrics';
import { audit, auditLog, toEdgeItems } from './controls';
import { recordActivity } from '../activity/ingest';

describe('team dashboard data', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);

  it('fills missing days with zeros, oldest first', () => {
    const now = Date.parse('2026-10-10T12:00:00Z');
    expect(fillDays([{ day: '2026-10-09', value: 3 }], 3, now)).toEqual([
      { day: '2026-10-08', value: 0 }, { day: '2026-10-09', value: 3 }, { day: '2026-10-10', value: 0 },
    ]);
  });

  it('counts events per day and reports growth', async () => {
    const now = Date.now();
    await incrementEvent(db, 'wallet_create_signed', now);
    await incrementEvent(db, 'wallet_create_signed', now);
    const trader = `0x${'c'.repeat(40)}`;
    await recordActivity(db, trader, true, [{ type: 'order_filled', ref: 'growth-fill', notionalUsd: 125, at: now - 60 * 60_000 }], now);
    await db.query("insert into rewards_accounts (address, referral_code, joined_at) values ('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'A', $1), ('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'B', $1)", [new Date(now)]);
    await db.query("update rewards_accounts set referred_by = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' where address = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'");
    const g = await growthMetrics(db, 7, now);
    expect(g.events.wallet_create_signed.at(-1)).toEqual({ day: new Date(now).toISOString().slice(0, 10), value: 2 });
    expect(g.signups.at(-1)?.value).toBe(2);
    expect(g.reportedVolume.at(-1)).toEqual({ day: new Date(now).toISOString().slice(0, 10), value: 125 });
    expect(g.topTraders[0]).toMatchObject({ address: '0xcccc…cccc', volume: 125, fills: 1 });
    expect(g.topReferrers).toEqual([{ address: '0xaaaa…aaaa', referred: 1 }]);
  });

  it('keeps an audit trail, newest first', async () => {
    await audit(db, '0x1', 'pause_trading', { reason: 'incident' });
    await audit(db, '0x1', 'resume_trading', { reason: 'fixed' });
    expect((await auditLog(db)).map((r) => r.action)).toEqual(['resume_trading', 'pause_trading']);
  });

  it('turns an operator change into Edge Config upserts', () => {
    expect(toEdgeItems({ tradingPaused: true, notice: '  Maintenance  ' })).toEqual([
      { operation: 'upsert', key: 'opsPauseTrading', value: true },
      { operation: 'upsert', key: 'opsNotice', value: 'Maintenance' },
    ]);
    expect(toEdgeItems({})).toEqual([]);
  });
});
