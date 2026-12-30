#!/usr/bin/env tsx
/**
 * Dedicated Polymarket Perps builder receipt collector.
 * Run as one always-on Node 24 service with the worker-only environment below.
 * It never places orders or signs transactions.
 */
import { connectPostgres } from '../apps/web/src/lib/server/rewards/postgres-client';
import { BuilderApiError, verifyBuilderWithRecovery } from '../apps/web/src/lib/server/builder-worker-recovery';
import { builderTraderFingerprint } from '../apps/web/src/lib/server/builder-trader-fingerprint';

const PERPS_API = 'https://api.perpetuals.polymarket.com';
const PERPS_WS = 'wss://ws.perpetuals.polymarket.com/v1/ws';
const DAY_MS = 24 * 60 * 60 * 1000;
const OVERLAP_MS = 15 * 60 * 1000;
const POLL_MS = 60 * 1000;
const DEEP_RECONCILE_MS = DAY_MS;
const MAX_WINDOW_MS = 90 * DAY_MS;
const PAGE_LIMIT = 20_000;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const DECIMAL = /^\d+(?:\.\d+)?$/;

type Receipt = {
  earning_id: string; trade_id: number | string; order_id: number | string; client_order_id?: string;
  instrument_id: number; trader: string; buy: boolean; side: 'maker' | 'taker'; sequence: number;
  timestamp: number; notional: string; fee_asset: string; fee: string; builder_fee: string;
  total_fee: string; fee_rate: string; price: string; quantity: string;
};
type ReceiptPage = { data: Receipt[]; more: boolean; cursor?: string; as_of_sequence: number };
type SettledSummary = {
  start_timestamp: number; end_timestamp: number; as_of_sequence: number;
  trader_count: number; active_approval_count: number;
  data: { fee_asset: string; fill_count: number; notional: string; builder_fee: string }[];
};
type WsEnvelope = { id?: number; op?: string; data?: { status?: string; error?: string } | Receipt[]; ch?: string; sq?: number };

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function safeReceipt(input: unknown): input is Receipt {
  if (!input || typeof input !== 'object') return false;
  const r = input as Partial<Receipt>;
  return typeof r.earning_id === 'string' && r.earning_id.length > 0 && r.earning_id.length <= 160
    && (typeof r.trade_id === 'number' || typeof r.trade_id === 'string')
    && (typeof r.order_id === 'number' || typeof r.order_id === 'string')
    && (r.client_order_id === undefined || (typeof r.client_order_id === 'string' && r.client_order_id.length <= 128))
    && Number.isInteger(r.instrument_id) && r.instrument_id! > 0
    && typeof r.trader === 'string' && ADDRESS.test(r.trader)
    && typeof r.buy === 'boolean' && (r.side === 'maker' || r.side === 'taker')
    && Number.isSafeInteger(r.sequence) && r.sequence! >= 0
    && Number.isSafeInteger(r.timestamp) && r.timestamp! > 0
    && typeof r.fee_asset === 'string' && r.fee_asset.length > 0 && r.fee_asset.length <= 24
    && [r.notional, r.fee, r.builder_fee, r.total_fee, r.fee_rate, r.price, r.quantity].every((n) => typeof n === 'string' && DECIMAL.test(n));
}

async function main() {
  const databaseUrl = required('BUILDER_ANALYTICS_DATABASE_URL');
  if (databaseUrl.startsWith('pglite:')) throw new Error('The builder worker requires persistent Postgres, not local PGlite.');
  const builderAddress = required('PERPS_BUILDER_ADDRESS').toLowerCase();
  const proxy = required('PERPS_BUILDER_PROXY');
  const secret = required('PERPS_BUILDER_SECRET');
  const hashSecret = required('PERPS_BUILDER_TRADER_HASH_SECRET');
  if (!ADDRESS.test(builderAddress) || !ADDRESS.test(proxy)) throw new Error('Builder and proxy values must be EVM addresses.');
  if (hashSecret.length < 32) throw new Error('PERPS_BUILDER_TRADER_HASH_SECRET must be at least 32 characters.');

  const { db, end } = connectPostgres(databaseUrl, { idleTimeout: 0 });
  // Read-only app-database connection. Wallet addresses are read only long
  // enough to derive fingerprints; they are never written to the analytics DB.
  const kolSourceUrl = process.env.KOL_ATTRIBUTION_READONLY_DATABASE_URL?.trim();
  const kolSource = kolSourceUrl && !kolSourceUrl.startsWith('pglite:')
    ? connectPostgres(kolSourceUrl, { idleTimeout: 0 }) : null;
  let stopped = false;
  let syncBusy = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectWake: (() => void) | undefined;
  const timers: { rest?: ReturnType<typeof setInterval>; deep?: ReturnType<typeof setInterval> } = {};
  const workerId = `${process.pid}-${Date.now()}`;

  const syncKolAttributionFingerprints = async () => {
    try {
      if (!kolSource) throw new Error('KOL attribution read-only source is not configured');
      let cursor: string | null = null;
      for (;;) {
        const attributions = await kolSource.db.query<{
          attribution_id: string; creator_id: number; campaign_id: number; link_id: number; address: string; attributed_at: string;
        }>(
          `select attribution_id, creator_id, campaign_id, link_id, address, attributed_at
             from kol_attributions where ($1::uuid is null or attribution_id > $1::uuid)
             order by attribution_id limit 1000`, [cursor],
        );
        if (!attributions.length) break;
        for (const attribution of attributions) {
          await db.query(
            `insert into kol_builder_attribution_fingerprints
               (attribution_id, creator_id, campaign_id, link_id, attributed_at, trader_fingerprint, synced_at)
             values ($1, $2, $3, $4, $5, $6, now())
             on conflict (attribution_id) do nothing`,
            [attribution.attribution_id, attribution.creator_id, attribution.campaign_id, attribution.link_id,
              attribution.attributed_at, builderTraderFingerprint(attribution.address, hashSecret)],
          );
          cursor = attribution.attribution_id;
        }
        if (attributions.length < 1000) break;
      }
      await db.query(`update perps_builder_ingestion_state set kol_mapping_synced_at = now(), kol_mapping_error = null,
        kol_mapping_coverage_start = (select min(attributed_at) from kol_builder_attribution_fingerprints), updated_at = now()
        where singleton = true`);
    } catch {
      // Do not log database exceptions: client libraries may include connection details.
      await db.query("update perps_builder_ingestion_state set kol_mapping_error = 'KOL attribution synchronization failed' where singleton = true");
      console.error(JSON.stringify({ event: 'kol_receipt_mapping_sync_failed' }));
    }
  };

  const saveStatus = async (patch: Record<string, unknown>) => {
    await db.query(
      `update perps_builder_ingestion_state set
         builder_address = $1, configured = true,
         ws_connected = coalesce($2::boolean, ws_connected),
         last_ws_message_at = coalesce($3::timestamptz, last_ws_message_at),
         last_rest_sync_at = coalesce($4::timestamptz, last_rest_sync_at),
         last_deep_reconcile_at = coalesce($5::timestamptz, last_deep_reconcile_at),
         as_of_sequence = case when $6::bigint is null then as_of_sequence else greatest(coalesce(as_of_sequence, $6::bigint), $6::bigint) end,
         latest_receipt_sequence = coalesce($7::bigint, latest_receipt_sequence),
         latest_receipt_at = coalesce($8::timestamptz, latest_receipt_at),
         settled_summary = coalesce($9::jsonb, settled_summary),
         settled_summary_start = coalesce($10::timestamptz, settled_summary_start),
         settled_summary_end = coalesce($11::timestamptz, settled_summary_end),
         settled_summary_synced_at = coalesce($12::timestamptz, settled_summary_synced_at),
         settled_summary_as_of_sequence = coalesce($13::bigint, settled_summary_as_of_sequence),
         receipt_coverage_start = coalesce(receipt_coverage_start, $15::timestamptz),
         last_error = $14, updated_at = now()
       where singleton = true`,
      [builderAddress, patch.wsConnected ?? null, patch.lastWsMessageAt ?? null, patch.lastRestSyncAt ?? null,
        patch.lastDeepReconcileAt ?? null, patch.asOfSequence ?? null, patch.latestReceiptSequence ?? null,
        patch.latestReceiptAt ?? null, patch.settledSummary ? JSON.stringify(patch.settledSummary) : null,
        patch.settledSummaryStart ?? null, patch.settledSummaryEnd ?? null, patch.settledSummarySyncedAt ?? null,
        patch.settledSummaryAsOfSequence ?? null, patch.lastError ?? null, patch.receiptCoverageStart ?? null],
    );
  };

  const insertReceipts = async (rows: unknown[]) => {
    for (const row of rows) {
      if (!safeReceipt(row)) throw new Error('Polymarket returned a builder receipt with an unsupported shape.');
      const r = row;
      await db.query(
        `insert into perps_builder_earnings
          (earning_id, trade_id, order_id, client_order_id, instrument_id, trader_fingerprint, buy, liquidity_side,
           notional, builder_fee, fee, total_fee, fee_rate, fee_asset, price, quantity, sequence, occurred_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         on conflict (earning_id) do nothing`,
        [r.earning_id, String(r.trade_id), String(r.order_id), r.client_order_id ?? null, r.instrument_id,
          builderTraderFingerprint(r.trader, hashSecret), r.buy, r.side, r.notional, r.builder_fee, r.fee, r.total_fee,
          r.fee_rate, r.fee_asset, r.price, r.quantity, r.sequence, new Date(r.timestamp).toISOString()],
      );
      await db.query(
        `update perps_builder_ingestion_state set
          latest_receipt_sequence = greatest(coalesce(latest_receipt_sequence, 0), $1::bigint),
          latest_receipt_at = greatest(coalesce(latest_receipt_at, $2::timestamptz), $2::timestamptz),
          updated_at = now() where singleton = true`, [r.sequence, new Date(r.timestamp).toISOString()],
      );
    }
  };

  const apiHeaders = { 'POLYMARKET-PROXY': proxy, 'POLYMARKET-SECRET': secret };
  const apiJson = async <T,>(url: URL): Promise<T> => {
    const response = await fetch(url, { headers: apiHeaders, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
    if (!response.ok) throw new BuilderApiError(response.status);
    return await response.json() as T;
  };

  const verifyAccount = async () => {
    const body = await apiJson<{ address?: string }>(new URL('/v1/account/credentials', PERPS_API));
    if (!body.address || !ADDRESS.test(body.address) || body.address.toLowerCase() !== builderAddress) {
      throw new Error('The Perps credentials do not match PERPS_BUILDER_ADDRESS; ingestion stopped to avoid reading the wrong account.');
    }
  };

  const reconcile = async (deep = false) => {
    if (syncBusy || stopped) return;
    syncBusy = true;
    const started = Date.now();
    try {
      await syncKolAttributionFingerprints();
      const [state] = await db.query<{ last_rest_sync_at: string | null; last_deep_reconcile_at: string | null }>(
        'select last_rest_sync_at, last_deep_reconcile_at from perps_builder_ingestion_state where singleton = true',
      );
      const now = Date.now();
      const deepDue = deep || !state?.last_deep_reconcile_at || now - new Date(state.last_deep_reconcile_at).getTime() >= DEEP_RECONCILE_MS;
      const from = deepDue
        ? now - MAX_WINDOW_MS
        : Math.max(now - MAX_WINDOW_MS, (state?.last_rest_sync_at ? new Date(state.last_rest_sync_at).getTime() : now - DAY_MS) - OVERLAP_MS);
      const end = now;
      let cursor: string | undefined;
      let asOfSequence: number | undefined;
      let pages = 0;
      do {
        const url = new URL('/v1/account/builder-earnings', PERPS_API);
        url.searchParams.set('start_timestamp', String(from));
        url.searchParams.set('end_timestamp', String(end));
        url.searchParams.set('sort', 'asc');
        if (asOfSequence !== undefined) url.searchParams.set('as_of_sequence', String(asOfSequence));
        if (cursor) url.searchParams.set('cursor', cursor);
        const page = await apiJson<ReceiptPage>(url);
        if (!Array.isArray(page.data) || !Number.isSafeInteger(page.as_of_sequence)) throw new Error('Polymarket returned an incomplete builder earnings page.');
        if (asOfSequence !== undefined && page.as_of_sequence !== asOfSequence) {
          throw new Error('Polymarket changed the indexed sequence during receipt pagination.');
        }
        asOfSequence = page.as_of_sequence;
        await insertReceipts(page.data);
        pages += 1;
        if (pages > PAGE_LIMIT) throw new Error('Builder earnings reconciliation exceeded the safe page limit.');
        if (!page.more) break;
        if (!page.cursor || page.cursor === cursor) throw new Error('Builder earnings pagination did not advance safely.');
        cursor = page.cursor;
      } while (!stopped);
      let settledSummary: SettledSummary | undefined;
      if (deepDue) {
        const url = new URL('/v1/account/builder-earnings-summary', PERPS_API);
        url.searchParams.set('start_timestamp', String(from));
        url.searchParams.set('end_timestamp', String(end));
        if (asOfSequence !== undefined) url.searchParams.set('as_of_sequence', String(asOfSequence));
        settledSummary = await apiJson<SettledSummary>(url);
        if (!Array.isArray(settledSummary.data) || settledSummary.as_of_sequence !== asOfSequence
          || settledSummary.start_timestamp !== from || settledSummary.end_timestamp !== end) {
          throw new Error('Polymarket settled earnings summary did not match the receipt snapshot.');
        }
        for (const asset of settledSummary.data) {
          if (typeof asset.fee_asset !== 'string' || !Number.isSafeInteger(asset.fill_count)
            || !DECIMAL.test(asset.notional) || !DECIMAL.test(asset.builder_fee)) {
            throw new Error('Polymarket returned an unsupported settled earnings summary.');
          }
        }
      }
      const syncedAt = new Date().toISOString();
      await saveStatus({
        lastRestSyncAt: syncedAt, asOfSequence, lastDeepReconcileAt: deepDue ? syncedAt : null,
        receiptCoverageStart: deepDue ? new Date(from).toISOString() : null,
        settledSummary, settledSummaryStart: settledSummary ? new Date(settledSummary.start_timestamp).toISOString() : null,
        settledSummaryEnd: settledSummary ? new Date(settledSummary.end_timestamp).toISOString() : null,
        settledSummarySyncedAt: settledSummary ? syncedAt : null,
        settledSummaryAsOfSequence: settledSummary?.as_of_sequence ?? null, lastError: null,
      });
      console.info(JSON.stringify({ event: 'builder_receipts_reconciled', pages, deep: deepDue, summaryReconciled: !!settledSummary, elapsedMs: Date.now() - started, asOfSequence }));
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 240) : 'Unknown builder earnings sync error';
      await saveStatus({ lastError: message });
      console.error(JSON.stringify({ event: 'builder_receipts_reconcile_failed', error: message }));
    } finally {
      syncBusy = false;
    }
  };

  const waitForAck = (ws: WebSocket, id: number): Promise<void> => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error('Polymarket Perps WebSocket acknowledgement timed out.')); }, 10_000);
    const onMessage = (event: MessageEvent) => {
      let message: WsEnvelope;
      try { message = JSON.parse(String(event.data)) as WsEnvelope; } catch { return; }
      if (message.id !== id) return;
      cleanup();
      const acknowledgement = message.data && !Array.isArray(message.data) ? message.data : undefined;
      if (acknowledgement?.status === 'err' || acknowledgement?.error) reject(new Error('Polymarket rejected builder stream authentication or subscription.'));
      else resolve();
    };
    const onClose = () => { cleanup(); reject(new Error('Polymarket Perps WebSocket closed during setup.')); };
    const cleanup = () => { clearTimeout(timeout); ws.removeEventListener('message', onMessage); ws.removeEventListener('close', onClose); };
    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onClose, { once: true });
  });

  const runSocket = async (): Promise<{ subscribed: boolean; lifetimeMs: number }> => {
    const startedAt = Date.now();
    const ws = new WebSocket(PERPS_WS);
    socket = ws;
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { ws.close(); reject(new Error('Polymarket Perps WebSocket connection timed out.')); }, 15_000);
      ws.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Could not connect to Polymarket Perps WebSocket.')); }, { once: true });
    });
    let reqId = 1;
    const post = async (op: Record<string, unknown>) => {
      const id = reqId++;
      const ack = waitForAck(ws, id);
      ws.send(JSON.stringify({ id, req: 'post', op }));
      await ack;
    };
    await post({ type: 'auth', args: { proxy, secret } });
    const subscribeId = reqId++;
    const subscribed = waitForAck(ws, subscribeId);
    ws.send(JSON.stringify({ id: subscribeId, req: 'sub', chs: ['builderFills'] }));
    await subscribed;
    await saveStatus({ wsConnected: true, lastError: null });

    let lastMessageAt = Date.now();
    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 0, req: 'post', op: { type: 'ping' } }));
    }, 25_000);
    const stale = setInterval(() => { if (Date.now() - lastMessageAt > 65_000) ws.close(); }, 5_000);
    let queue = Promise.resolve();
    const onMessage = (event: MessageEvent) => {
      lastMessageAt = Date.now();
      let message: WsEnvelope;
      try { message = JSON.parse(String(event.data)) as WsEnvelope; } catch { return; }
      if (message.ch !== 'builderFills' || !Array.isArray(message.data)) return;
      const receipts = message.data;
      const receivedAt = new Date().toISOString();
      queue = queue.then(async () => {
        await insertReceipts(receipts);
        await saveStatus({ wsConnected: true, lastWsMessageAt: receivedAt, lastError: null });
      }).catch(async (error: unknown) => {
        const detail = error instanceof Error ? error.message.slice(0, 240) : 'Unsupported builder stream event';
        await saveStatus({ lastError: detail });
        console.error(JSON.stringify({ event: 'builder_stream_event_failed', error: detail }));
      });
    };
    ws.addEventListener('message', onMessage);
    await new Promise<void>((resolve) => ws.addEventListener('close', () => resolve(), { once: true }));
    clearInterval(ping);
    clearInterval(stale);
    ws.removeEventListener('message', onMessage);
    await queue;
    await saveStatus({ wsConnected: false });
    return { subscribed: true, lifetimeMs: Date.now() - startedAt };
  };

  const requestShutdown = () => {
    if (stopped) return;
    stopped = true;
    if (timers.rest) clearInterval(timers.rest);
    if (timers.deep) clearInterval(timers.deep);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectWake?.();
    socket?.close();
  };
  process.once('SIGTERM', requestShutdown);
  process.once('SIGINT', requestShutdown);

  const [lock] = await db.query<{ locked: boolean }>('select pg_try_advisory_lock(hashtext($1)) as locked', ['perpsx-builder-earnings-worker']);
  if (!lock?.locked) throw new Error('Another PerpsX builder earnings worker already holds the database lock.');
  try {
    const verified = await verifyBuilderWithRecovery({
      verify: verifyAccount,
      stopped: () => stopped,
      wait: (milliseconds) => new Promise<void>((resolve) => {
        const finish = () => { reconnectTimer = undefined; reconnectWake = undefined; resolve(); };
        reconnectWake = finish;
        reconnectTimer = setTimeout(finish, milliseconds);
      }),
      failed: async (error, retryMs) => {
        const detail = error instanceof BuilderApiError ? error.message : 'Builder account verification failed.';
        await db.query('update perps_builder_ingestion_state set configured = false, ws_connected = false, last_error = $1, updated_at = now() where singleton = true', [detail]);
        console.error(JSON.stringify({ event: 'builder_account_verification_failed', error: detail, retryMs }));
      },
    });
    if (!verified) return;
    await saveStatus({ wsConnected: false, lastError: null });
    await reconcile(true);
    timers.rest = setInterval(() => void reconcile(false), POLL_MS);
    timers.deep = setInterval(() => void reconcile(true), DEEP_RECONCILE_MS);
    console.info(JSON.stringify({ event: 'builder_worker_started', workerId, builderAddress, pollingMs: POLL_MS }));

    let reconnectAttempt = 0;
    while (!stopped) {
      try {
        const result = await runSocket();
        reconnectAttempt = result.lifetimeMs > 60_000 ? 0 : reconnectAttempt + 1;
        if (result.subscribed) await reconcile(true);
      }
      catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 240) : 'Unknown WebSocket error';
        await saveStatus({ wsConnected: false, lastError: message });
        if (!stopped) console.error(JSON.stringify({ event: 'builder_stream_disconnected', error: message }));
        reconnectAttempt += 1;
      }
      socket = null;
      if (!stopped) {
        const backoff = Math.min(60_000, 1_000 * 2 ** Math.min(reconnectAttempt, 6)) + Math.floor(Math.random() * 500);
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            reconnectTimer = undefined;
            reconnectWake = undefined;
            resolve();
          };
          reconnectWake = finish;
          reconnectTimer = setTimeout(finish, backoff);
        });
      }
    }
  } finally {
    requestShutdown();
    try {
      await db.query('update perps_builder_ingestion_state set ws_connected = false, updated_at = now() where singleton = true');
      await db.query('select pg_advisory_unlock(hashtext($1))', ['perpsx-builder-earnings-worker']);
    } finally {
      await Promise.allSettled([end(), kolSource?.end() ?? Promise.resolve()]);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Builder worker failed to start.');
  process.exit(1);
});
