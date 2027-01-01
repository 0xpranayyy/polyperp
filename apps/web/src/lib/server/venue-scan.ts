import type { Db } from './rewards/db';

// Keep SQLSTATE / HTTP status only. Provider messages can contain wallet addresses.
export function scanError(error: unknown) {
  const code = (error as {code?: unknown} | null)?.code;
  if (typeof code === 'string' && /^[A-Z0-9_]{3,24}$/.test(code)) return code;
  if (error instanceof Error && /^(Invalid fill|Unsafe venue identifier|Invalid venue identifier|Incomplete page|Venue HTTP [0-9]{3})$/.test(error.message)) return error.message;
  return error instanceof Error ? error.name : 'unknown';
}

type Job = { address: string; since_ms: string; until_ms: string; cursor: string | null };
function id(value: unknown) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw Error('Unsafe venue identifier');
  if (!/^\d{1,24}$/.test(String(value))) throw Error('Invalid venue identifier');
  return String(value);
}

async function fetchPage(job: Job, request: typeof fetch) {
  const url = new URL('https://api.perpetuals.polymarket.com/v1/info/fills');
  url.search = new URLSearchParams({ address: job.address, sort: 'asc',
    start_timestamp: String(job.since_ms), end_timestamp: String(job.until_ms),
    ...(job.cursor ? { cursor: job.cursor } : {}) }).toString();
  const res = await request(url, { cache: 'no-store', signal: AbortSignal.timeout(4500), redirect: 'error' });
  if (!res.ok) throw Error('Venue HTTP ' + res.status);
  const page = await res.json();
  if (!Array.isArray(page.data) || typeof page.more !== 'boolean' ||
    (page.more && (!page.cursor || typeof page.cursor !== 'string' || page.cursor === job.cursor))) throw Error('Incomplete page');
  const rows = [];
  for (const f of page.data) {
    if (f.liquidation || f.adl || f.settlement) continue;
    if (!['long','short'].includes(f.side) || !Number.isSafeInteger(f.timestamp) ||
        !/^\d+(\.\d+)?$/.test(String(f.builder_fee))) throw Error('Invalid fill');
    rows.push({ trade: id(f.trade_id), oid: id(f.order_id), side: f.side === 'long' ? 'buy' : 'sell',
      market: '#' + id(f.instrument_id), at: new Date(f.timestamp).toISOString(), charged: f.builder_fee });
  }
  return { rows, cursor: page.more ? page.cursor as string : null };
}

// No access to wallet secrets. Keep a fixed time window across paginated requests.
// Claims expire after a crash. Never hold a database transaction across network I/O.
export async function scanVenue(db: Db, request = fetch) {
  const deadline = Date.now() + 40000;
  await db.exec(`
    delete from venue_scan where attempted < now()-interval '31 days';
    delete from venue_fill where at < now()-interval '30 days';
    insert into venue_scan(address)
      select account_wallet from perpsx_trading_sessions where revoked_at is null and expires_at > now()
      union select address from activity_events where verified and type='order_placed'
        and at > now()-interval '30 days' and address ~ '^0x[0-9a-f]{40}$'
      on conflict do nothing;
  `);
  let pages = 0, failed = 0;
  async function run() {
    while (Date.now() < deadline && pages + failed < 48) {
      const [job] = await db.query<Job>(`
        update venue_scan set attempted=now(),
          since_ms=coalesce(since_ms,floor(extract(epoch from coalesce(synced-interval '1 hour',now()-interval '30 days'))*1000)::bigint),
          until_ms=coalesce(until_ms,floor(extract(epoch from now()-interval '10 seconds')*1000)::bigint)
        where address=(select address from venue_scan s
          where (attempted is null or attempted < now()-interval '2 minutes')
          and (exists (select 1 from perpsx_trading_sessions where account_wallet=s.address and revoked_at is null and expires_at>now())
            or exists (select 1 from activity_events where address=s.address and verified and type='order_placed' and at>now()-interval '30 days'))
          order by attempted nulls first limit 1 for update skip locked)
        returning address,since_ms,until_ms,cursor`);
      if (!job) return;
      let stage = 'fetch';
      try {
        const { rows, cursor } = await fetchPage(job, request);
        stage = 'persist';
        await db.tx(async tx => {
          await tx.query(`insert into venue_fill(address,trade,oid,side,market,at,charged)
            select $1,trade,oid,side,market,at,charged from jsonb_to_recordset($2::text::jsonb)
              as r(trade text,oid text,side text,market text,at timestamptz,charged numeric)
            on conflict do nothing`, [job.address, JSON.stringify(rows)]);
          await tx.query(cursor ? 'update venue_scan set cursor=$2,failed=false where address=$1'
            : 'update venue_scan set synced=to_timestamp(until_ms/1000.0),since_ms=null,until_ms=null,cursor=null,failed=false where address=$1',
            cursor ? [job.address,cursor] : [job.address]);
        });
        pages++;
      } catch (error) {
        console.warn('venue-reader', stage, scanError(error));
        failed++;
        await db.query('update venue_scan set failed=true where address=$1',[job.address]);
        if (failed >= 4) return;
      }
    }
  }
  await Promise.all([run(),run()]);
  return { pages, failed };
}
