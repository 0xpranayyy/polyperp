import 'server-only';
import { createPublicClient } from '@polymarket/client';
import { rewardsDb } from '../rewards/postgres';
import { edgeConfigEndpoint } from '../ops';

export interface HealthCheck {
  key: string;
  label: string;
  status: 'ok' | 'degraded' | 'down' | 'not configured';
  latencyMs: number | null;
  detail: string | null;
}

// Endpoints from the SDK's production environment config (not in its public types).
const RELAYER_URL = 'https://relayer-v2.polymarket.com';
const DEFAULT_RPC = 'https://polygon.drpc.org';
const TIMEOUT_MS = 5_000;
const SLOW_MS = 1_500;

/** One retry before reporting "down", so a single dropped connection is not an alarm. */
async function timed(key: string, label: string, run: () => Promise<string | null>): Promise<HealthCheck> {
  const first = await attempt(key, label, run);
  return first.status === 'down' ? attempt(key, label, run) : first;
}

async function attempt(key: string, label: string, run: () => Promise<string | null>): Promise<HealthCheck> {
  const start = Date.now();
  try {
    const detail = await Promise.race([
      run(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS)),
    ]);
    const latencyMs = Date.now() - start;
    return { key, label, status: latencyMs > SLOW_MS ? 'degraded' : 'ok', latencyMs, detail };
  } catch (e) {
    return { key, label, status: 'down', latencyMs: null, detail: e instanceof Error ? e.message.slice(0, 160) : 'failed' };
  }
}

const skip = (key: string, label: string): HealthCheck => ({ key, label, status: 'not configured', latencyMs: null, detail: null });

/** Live checks of every dependency the app needs, in parallel. Read-only. */
export async function runHealthChecks(): Promise<HealthCheck[]> {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || DEFAULT_RPC;
  const redisUrl = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)?.trim();
  const redisToken = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)?.trim();
  const edge = edgeConfigEndpoint(process.env.EDGE_CONFIG?.trim());

  return Promise.all([
    timed('perps', 'Polymarket Perps API', async () => {
      const tickers = await createPublicClient().fetchPerpsTickers();
      return `${tickers.length} tickers`;
    }),
    timed('relayer', 'Polymarket relayer', async () => {
      const res = await fetch(`${RELAYER_URL}/deployed?address=0x0000000000000000000000000000000000000001`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return 'reachable';
    }),
    timed('rpc', 'Polygon RPC', async () => {
      const res = await fetch(rpcUrl, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) });
      const body = (await res.json()) as { result?: string; error?: { message?: string } };
      if (!body.result) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      return `block ${parseInt(body.result, 16).toLocaleString('en-US')}`;
    }),
    process.env.DATABASE_URL?.trim()
      ? timed('db', 'Database', async () => { await (await rewardsDb()).query('select 1'); return process.env.DATABASE_URL!.startsWith('pglite:') ? 'local file database' : 'Postgres'; })
      : Promise.resolve(skip('db', 'Database')),
    redisUrl && redisToken
      ? timed('redis', 'Redis (rate limits)', async () => {
          const res = await fetch(`${redisUrl.replace(/\/$/, '')}/ping`, { cache: 'no-store', headers: { Authorization: `Bearer ${redisToken}` } });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return 'PONG';
        })
      : Promise.resolve(skip('redis', 'Redis (rate limits)')),
    edge
      ? timed('edge', 'Edge Config (pause switches)', async () => {
          const res = await fetch(edge, { cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return 'readable';
        })
      : Promise.resolve(skip('edge', 'Edge Config (pause switches)')),
  ]);
}
