import 'server-only';

/**
 * Operational switches for incidents. Two sources, either of which can pause:
 *
 * - Server environment variables (OPS_PAUSE_TRADING, OPS_PAUSE_WALLET_SETUP,
 *   OPS_PAUSE_BUILDER_FEE, OPS_NOTICE): change in Vercel, then redeploy.
 * - Vercel Edge Config items (opsPauseTrading, opsPauseWalletSetup,
 *   opsPauseBuilderFee, opsNotice), when EDGE_CONFIG is set: take effect
 *   within seconds, no deploy.
 *
 * See docs/RUNBOOK.md.
 */
export interface OpsFlags {
  /** Block new and position-increasing orders. Closing and reduce-only stay open. */
  tradingPaused: boolean;
  /** Block Polymarket wallet creation and relayer-signed funding. */
  walletSetupPaused: boolean;
  /** Stop attributing new trading sessions to the PerpsX builder (no builder fee). */
  builderFeePaused: boolean;
  /** Optional message shown to every visitor. */
  notice: string | null;
}

const NOTICE_MAX = 280;
const EDGE_TTL_MS = 10_000;
const EDGE_TIMEOUT_MS = 1_000;

const on = (v: unknown) => v === true || (typeof v === 'string' && /^(1|true|yes|on)$/i.test(v.trim()));
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, NOTICE_MAX) : null);

export function envOpsFlags(): OpsFlags {
  return {
    tradingPaused: on(process.env.OPS_PAUSE_TRADING),
    walletSetupPaused: on(process.env.OPS_PAUSE_WALLET_SETUP),
    builderFeePaused: on(process.env.OPS_PAUSE_BUILDER_FEE),
    notice: text(process.env.OPS_NOTICE),
  };
}

/** Parse an Edge Config connection string: https://edge-config.vercel.com/<id>?token=<token>. */
export function edgeConfigEndpoint(connection: string | undefined): string | null {
  if (!connection) return null;
  try {
    const u = new URL(connection);
    const id = u.pathname.replace(/^\//, '');
    const token = u.searchParams.get('token');
    if (!id || !token) return null;
    return `${u.origin}/${id}/items?token=${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}

let edgeCache: { at: number; items: Record<string, unknown> } | null = null;

async function edgeItems(now: number): Promise<Record<string, unknown>> {
  const endpoint = edgeConfigEndpoint(process.env.EDGE_CONFIG?.trim());
  if (!endpoint) return {};
  if (edgeCache && now - edgeCache.at < EDGE_TTL_MS) return edgeCache.items;
  try {
    const res = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(EDGE_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`edge config ${res.status}`);
    const items = (await res.json()) as Record<string, unknown>;
    edgeCache = { at: now, items };
    return items;
  } catch {
    // Keep the last known switches rather than silently un-pausing.
    return edgeCache?.items ?? {};
  }
}

export function mergeOpsFlags(env: OpsFlags, edge: Record<string, unknown>): OpsFlags {
  return {
    tradingPaused: env.tradingPaused || on(edge.opsPauseTrading),
    walletSetupPaused: env.walletSetupPaused || on(edge.opsPauseWalletSetup),
    builderFeePaused: env.builderFeePaused || on(edge.opsPauseBuilderFee),
    notice: text(edge.opsNotice) ?? env.notice,
  };
}

export async function readOpsFlags(now = Date.now()): Promise<OpsFlags> {
  return mergeOpsFlags(envOpsFlags(), await edgeItems(now));
}
