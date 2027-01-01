import { expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import { placedRef } from '../activity-client';
import { recordActivity } from './activity/ingest';
import { fillCoverage } from './fill-coverage';

it('matches partial fills independently and separates lag, unrelated wallets and bad fees', async () => {
  const db = await createTestDb();
  const now = Date.now();
  const at = now - 3600000;
  const range = { start: null, end: new Date(now).toISOString() };
  const wallet = '0x' + 'a'.repeat(40);
  const fill = (id: number) => ({ type: 'order_filled' as const, at, side: 'buy', ref: `fill:${id}:buy`, reason: 'oid_98' });
  await recordActivity(db, wallet, true, [
    { type: 'order_placed', ref: placedRef('client', '98', 0.0003), at },
    fill(1), fill(2), fill(2), fill(3), fill(4), { ...fill(5), at: now - 5000 },
  ]);
  await recordActivity(db, '0x' + 'b'.repeat(40), true, [fill(6)]);
  await recordActivity(db, wallet, false, [fill(7)]);
  for (const [id, fee, rate] of [['1','0.03','0.0003'], ['3','0.02','0.0002'], ['4','0','0.0003']]) {
    await db.query(`insert into perps_builder_earnings
      (earning_id,trade_id,order_id,instrument_id,trader_fingerprint,buy,liquidity_side,notional,builder_fee,fee,total_fee,fee_rate,fee_asset,price,quantity,sequence,occurred_at)
      values ($1,$1,'98',6,$2,true,'taker',100,$3,0,0,$4,'pUSD',100,1,1,$5)`,
      [id, 'a'.repeat(64), fee, rate, new Date(at).toISOString()]);
  }
  const result = await fillCoverage(db, db, range, range.end);
  expect(result).toMatchObject({ matched: 1, review: 3, pending: 1, unlinked: 1 });
  expect(result.issues.map(i => i.reason).sort()).toEqual(['Fee mismatch','Rate mismatch','Receipt missing']);
  expect(await fillCoverage(db, db, range, null)).toMatchObject({ pending: 2, review: 2 });
}, 60000);

import { scanVenue } from './venue-scan';

it('reads venue fills without browser fill events and resumes after an outage', async () => {
  const db = await createTestDb();
  const at = Date.now()-3600000;
  const wallet = '0x'+'a'.repeat(40);
  await recordActivity(db,wallet,true,[{ type:'order_placed',ref:placedRef('client','98',0.0003),at }]);
  const row = {trade_id:42,order_id:98,side:'short',instrument_id:6,timestamp:at,builder_fee:'0'};
  await scanVenue(db,async () => Response.json({data:[row,row,{...row,trade_id:43,adl:true}],more:true,cursor:'next'}));
  const retry = () => db.query("update venue_scan set attempted=now()-interval '5 minutes'");
  await retry();
  expect(await scanVenue(db,async () => new Response(null,{status:429}))).toEqual({pages:0,failed:1});
  expect(await db.query('select synced,cursor from venue_scan')).toEqual([{synced:null,cursor:'next'}]);
  await retry();
  let url = '';
  await scanVenue(db,async input => {
    url=String(input);
    return Response.json({data:[{...row,trade_id:44,order_id:100}],more:false});
  });
  expect(url).toContain('cursor=next');
  const end=new Date().toISOString();
  expect(await fillCoverage(db,db,{start:null,end},end)).toMatchObject({
    venue:2,review:1,unlinked:1,evidence:{noFee:1},scan:{errors:0,delayed:0},issues:[{reason:'No builder fee or receipt'}]});

  await recordActivity(db,wallet,true,[{type:'order_placed',ref:'op:stopLoss:100:untagged',at}]);
  expect((await fillCoverage(db,db,{start:null,end},end)).issues.map(i=>i.reason))
    .toContain('Protective order submitted without builder tag');
  await db.query("delete from activity_events where ref like '%:op:stopLoss:100:untagged'");
  const client = 'c'.repeat(32);
  await recordActivity(db,wallet,true,[{type:'order_placed',ref:'op:'+client,at}]);
  const history = {type:'integration_health' as const,ref:'history:100:'+client,at};
  await recordActivity(db,'0x'+'b'.repeat(40),true,[history]);
  expect((await fillCoverage(db,db,{start:null,end},end)).unlinked).toBe(1);
  await recordActivity(db,wallet,true,[history]);
  expect(await fillCoverage(db,db,{start:null,end},end)).toMatchObject({unlinked:0,review:2,evidence:{recovered:1}});
},60000);
