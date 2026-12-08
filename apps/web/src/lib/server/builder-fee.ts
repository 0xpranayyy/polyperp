import 'server-only';
import { createPublicClient } from '@polymarket/client';
import { readOpsFlags } from './ops';

/**
 * PerpsX builder fee on Polymarket Perps (off unless switched on). Every
 * order fails closed unless builder attribution is active; opening/increasing
 * exposure also requires fee approval. Cancellation and read-only recovery
 * remain available without trade attribution.
 *
 * How the venue charges it (SDK 0.12, experimental API): a trading session
 * opened with `builderAttribution: <builder address>` attributes its orders to
 * that builder, at the lower of the builder's platform cap and the fee the
 * trader has approved. A trader who has not approved pays nothing and the
 * session opens normally ("missing approval counts as zero"). The trader
 * approves once, with one signature, and can revoke at any time.
 *
 * Configuration (server environment):
 *   PERPS_BUILDER_FEE_ENABLED   the switch; anything but a truthy value is off
 *   PERPS_BUILDER_ADDRESS       the builder account registered with Polymarket Perps
 *   PERPS_BUILDER_FEE_RATE      fraction of executed notional, e.g. 0.0003 = 0.03%
 * Pause instantly with the Edge Config item `opsPauseBuilderFee` (or
 * OPS_PAUSE_BUILDER_FEE).
 *
 * The fee also stays off when Polymarket reports the builder as unregistered
 * or disabled, when the rate is above its cap, or when that check fails.
 */

/** Typo guard: 0.1% of notional. A rate like 0.02 (2%) is refused outright. */
export const MAX_FEE_RATE = 0.001;

const STATUS_TTL_MS = 5 * 60_000;
const perpsStatusClient = createPublicClient();

const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test(v?.trim() ?? '');

export interface BuilderFeeSettings {
  builderAddress: string;
  /** Decimal string exactly as approved by the trader, e.g. "0.0003". */
  feeRate: string;
  required: boolean;
}

export type BuilderFeeOff =
  | 'switched_off' | 'paused' | 'bad_address' | 'bad_rate'
  | 'status_unavailable' | 'not_registered' | 'builder_disabled' | 'admission_disabled' | 'above_cap';

/** Parse the environment. Pure, so the guards are testable. */
export function parseBuilderFeeSettings(env: Record<string, string | undefined>): BuilderFeeSettings | BuilderFeeOff {
  if (!on(env.PERPS_BUILDER_FEE_ENABLED)) return 'switched_off';
  const builderAddress = env.PERPS_BUILDER_ADDRESS?.trim().toLowerCase() ?? '';
  if (!/^0x[0-9a-f]{40}$/.test(builderAddress) || /^0x0{40}$/.test(builderAddress)) return 'bad_address';
  const feeRate = env.PERPS_BUILDER_FEE_RATE?.trim() ?? '';
  // Plain decimal only (no exponent, no sign), strictly positive, at most the typo guard.
  if (!/^(0|[1-9]\d*)?(\.\d{1,8})?$/.test(feeRate) || feeRate === '' || feeRate === '.') return 'bad_rate';
  const rate = Number(feeRate);
  if (!(rate > 0) || rate > MAX_FEE_RATE) return 'bad_rate';
  // PerpsX policy: all orders need a builder tag, and new exposure also needs
  // current trader consent. This setting is always mandatory in production.
  return { builderAddress, feeRate, required: true };
}

/** Polymarket's public builder record (GET /v1/info/builder). */
export interface PublicBuilderStatus {
  registered: boolean;
  enabled: boolean;
  admissionEnabled: boolean;
  maxFeeRate: number;
}

export function checkAgainstVenue(settings: BuilderFeeSettings, status: PublicBuilderStatus | null): BuilderFeeOff | null {
  if (!status) return 'status_unavailable';
  if (!status.registered) return 'not_registered';
  if (!status.enabled) return 'builder_disabled';
  if (!status.admissionEnabled) return 'admission_disabled';
  if (!(Number(settings.feeRate) <= status.maxFeeRate)) return 'above_cap';
  return null;
}

let statusCache: { at: number; address: string; status: PublicBuilderStatus | null } | null = null;

async function fetchPublicBuilderStatus(address: string, now: number): Promise<PublicBuilderStatus | null> {
  if (statusCache && statusCache.address === address && now - statusCache.at < STATUS_TTL_MS) return statusCache.status;
  let status: PublicBuilderStatus | null = null;
  try {
    // Use Polymarket's SDK parser so new/missing status fields fail closed.
    const body = await perpsStatusClient.fetchPerpsBuilderStatus({ address });
    const cap = Number(body.maxFeeRate);
    if (typeof body.registered === 'boolean' && typeof body.enabled === 'boolean'
      && typeof body.admissionEnabled === 'boolean' && Number.isFinite(cap)) {
      status = { registered: body.registered, enabled: body.enabled, admissionEnabled: body.admissionEnabled, maxFeeRate: cap };
    }
  } catch {
    status = null; // fee stays off; the client order gate pauses all orders
  }
  // Cache failures briefly too, so an outage does not add a request per page view.
  statusCache = { at: now, address, status };
  return status;
}

export interface BuilderFeeState {
  active: BuilderFeeSettings | null;
  /** Why the fee is off, for the team dashboard. Null when active. */
  off: BuilderFeeOff | null;
  /** Mandatory policy survives a paused or unavailable public builder status. */
  required: boolean;
}

/** The fee settings to hand to browsers, or why there are none. */
export async function readBuilderFee(now = Date.now()): Promise<BuilderFeeState> {
  const required = true;
  const parsed = parseBuilderFeeSettings(process.env);
  if (typeof parsed === 'string') return { active: null, off: parsed, required };
  if ((await readOpsFlags(now)).builderFeePaused) return { active: null, off: 'paused', required };
  const off = checkAgainstVenue(parsed, await fetchPublicBuilderStatus(parsed.builderAddress, now));
  return off ? { active: null, off, required } : { active: parsed, off: null, required };
}

/** Test hook. */
export function resetBuilderStatusCache() {
  statusCache = null;
}
