'use client';

/**
 * Builder attribution status for the Polymarket Builders Program.
 *
 * The Builder secret stays server-side; the browser only learns whether
 * attribution is configured and the public builder code, via
 * /api/builder/status. Relayer requests are signed by /api/funding/sign.
 *
 * Attribution is what credits routed volume to our builder profile and puts us
 * on builders.polymarket.com, so it should be ON wherever it CAN be on. It is
 * therefore derived from whether the server actually holds credentials rather
 * than from a separate hand-set flag — the old NEXT_PUBLIC_BUILDER_ATTRIBUTION_
 * ENABLED default meant a correctly-configured deployment still routed every
 * order unattributed until someone remembered to flip it.
 *
 * `NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED=false` still force-disables, for
 * environments that must not be attributed (local dev against mainnet, a fork).
 */

const FORCE_DISABLED = process.env.NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED === 'false';

/** The PerpsX builder fee on Perps, when the server has it switched on. */
export interface PerpsBuilderFeeSettings {
  builderAddress: string;
  feeRate: string;
  required: boolean;
}

export interface BuilderStatus {
  attributionEnabled: boolean;
  builderCode: string | null;
  perpsFee: PerpsBuilderFeeSettings | null;
}

let cached: BuilderStatus | null = null;
let inflight: Promise<BuilderStatus> | null = null;

const DISABLED: BuilderStatus = { attributionEnabled: false, builderCode: null, perpsFee: null };

/** Whether the server holds builder credentials. Cached for the session. */
export async function fetchBuilderStatus(): Promise<BuilderStatus> {
  if (FORCE_DISABLED) return DISABLED;
  if (cached) return cached;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const res = await fetch('/api/builder/status', { cache: 'no-store' });
      if (!res.ok) return DISABLED;
      const data = (await res.json()) as Partial<BuilderStatus>;
      return {
        attributionEnabled: !!data.attributionEnabled,
        builderCode: data.builderCode ?? null,
        perpsFee: parsePerpsFee(data.perpsFee),
      };
    } catch {
      return DISABLED;
    } finally {
      inflight = null;
    }
  })();

  cached = await inflight;
  return cached;
}

/** Trust only well-formed settings; anything else leaves the fee off. */
export function parsePerpsFee(v: unknown): PerpsBuilderFeeSettings | null {
  if (!v || typeof v !== 'object') return null;
  const { builderAddress, feeRate, required } = v as Record<string, unknown>;
  if (typeof builderAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(builderAddress)) return null;
  if (typeof feeRate !== 'string' || !(Number(feeRate) > 0) || Number(feeRate) > 0.001) return null;
  return { builderAddress, feeRate, required: required === true };
}
