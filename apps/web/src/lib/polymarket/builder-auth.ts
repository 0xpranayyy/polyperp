'use client';

import { remoteBuilderSigning, type ApiKeyAuthorization } from '@polymarket/client';

/**
 * Builder attribution for the Polymarket Builders Program.
 *
 * The Builder secret stays server-side (see /api/builder/sign); the browser
 * only learns whether attribution is configured, via /api/builder/status.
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

export interface BuilderStatus {
  attributionEnabled: boolean;
  builderCode: string | null;
}

let cached: BuilderStatus | null = null;
let inflight: Promise<BuilderStatus> | null = null;

const DISABLED: BuilderStatus = { attributionEnabled: false, builderCode: null };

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

/** Synchronous view of the last known status; null until first fetch resolves. */
export function getCachedBuilderStatus(): BuilderStatus | null {
  return FORCE_DISABLED ? DISABLED : cached;
}

/**
 * Authorizes SDK requests under our builder profile via remote HMAC signing.
 *
 * Returns undefined when attribution is unavailable, so an unconfigured
 * environment trades unattributed rather than failing every request.
 */
export function builderAttributionAuth(): ApiKeyAuthorization | undefined {
  if (FORCE_DISABLED) return undefined;
  // A null cache means status has not resolved yet. Attribution is best-effort
  // per request, so attach the signer optimistically: /api/builder/sign answers
  // 503 when unconfigured and the SDK proceeds unattributed.
  if (cached && !cached.attributionEnabled) return undefined;
  return remoteBuilderSigning({ url: '/api/builder/sign' });
}
