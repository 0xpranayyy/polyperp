'use client';

/**
 * Builder integration configuration. Credential presence does not prove that
 * Polymarket credits Perps orders; the separate Perps fee path is exposed only
 * through `perpsFee`. The builder code is used by the Bridge integration.
 * Secrets remain server-side.
 */

const FORCE_DISABLED = process.env.NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED === 'false';

/** The PerpsX builder fee on Perps, when the server has it switched on. */
export interface PerpsBuilderFeeSettings {
  builderAddress: string;
  feeRate: string;
  required: boolean;
}

export interface BuilderStatus {
  builderCredentialsConfigured: boolean;
  builderCode: string | null;
  perpsFee: PerpsBuilderFeeSettings | null;
  perpsFeeRequired: boolean;
}

let cached: BuilderStatus | null = null;
let cachedAt = 0;
let inflight: Promise<BuilderStatus> | null = null;
const CACHE_TTL_MS = 30_000;

// Fail closed for new exposure if status cannot be loaded. PerpsX attribution
// is mandatory; an unavailable status endpoint must never silently untag orders.
const DISABLED: BuilderStatus = { builderCredentialsConfigured: false, builderCode: null, perpsFee: null, perpsFeeRequired: true };

/** Whether the server holds builder credentials; this is not trade-credit status. */
export async function fetchBuilderStatus(opts: { force?: boolean } = {}): Promise<BuilderStatus> {
  if (FORCE_DISABLED) return DISABLED;
  if (!opts.force && cached && Date.now() - cachedAt < CACHE_TTL_MS) return cached;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      // Session creation may need to show a wallet signature promptly. Builder
      // status should not hold session restoration indefinitely; failures
      // return a fail-closed mandatory-attribution policy for new orders.
      const res = await fetch('/api/builder/status', {
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) { cached = null; return DISABLED; }
      const data = (await res.json()) as Partial<BuilderStatus>;
      const status = {
        builderCredentialsConfigured: data.builderCredentialsConfigured === true,
        builderCode: data.builderCode ?? null,
        perpsFee: parsePerpsFee(data.perpsFee),
        perpsFeeRequired: data.perpsFeeRequired !== false,
      };
      cached = status;
      cachedAt = Date.now();
      return status;
    } catch {
      // A transient network failure must not poison the browser session for its lifetime.
      cached = null;
      return DISABLED;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Trust only well-formed settings; anything else leaves the fee off. */
export function parsePerpsFee(v: unknown): PerpsBuilderFeeSettings | null {
  if (!v || typeof v !== 'object') return null;
  const { builderAddress, feeRate, required } = v as Record<string, unknown>;
  if (typeof builderAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(builderAddress)) return null;
  if (typeof feeRate !== 'string' || !(Number(feeRate) > 0) || Number(feeRate) > 0.001) return null;
  return { builderAddress, feeRate, required: required === true };
}
