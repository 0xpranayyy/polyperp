'use client';

import { remoteBuilderSigning, type ApiKeyAuthorization } from '@polymarket/client';

/**
 * The Builder secret stays server-side (see /api/builder/sign); the browser
 * only needs to know whether attribution is configured. Toggle this once the
 * POLY_BUILDER_* server env vars are set, so environments without them keep
 * trading unattributed instead of failing requests.
 */
const ATTRIBUTION_ENABLED = process.env.NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED === 'true';

/** Authorizes SDK requests under the PerpsX builder profile via remote HMAC signing. */
export function builderAttributionAuth(): ApiKeyAuthorization | undefined {
  if (!ATTRIBUTION_ENABLED) return undefined;
  return remoteBuilderSigning({ url: '/api/builder/sign' });
}
