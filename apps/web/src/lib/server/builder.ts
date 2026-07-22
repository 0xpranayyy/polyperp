import 'server-only';

/**
 * Builder attribution credentials for the Polymarket Builders Program.
 * Server-only — the secret signs requests via HMAC and must never reach the
 * browser. Only the derived signature is handed back per-request.
 * Create at polymarket.com/settings?tab=builder.
 */
export function getBuilderCredentials(): { key: string; secret: string; passphrase: string } | null {
  const key = process.env.POLY_BUILDER_API_KEY?.trim();
  const secret = process.env.POLY_BUILDER_SECRET?.trim();
  const passphrase = process.env.POLY_BUILDER_PASSPHRASE?.trim();
  if (!key || !secret || !passphrase) return null;
  return { key, secret, passphrase };
}

export function isBuilderConfigured(): boolean {
  return getBuilderCredentials() !== null;
}

/** Public bytes32 builder identifier (safe to expose; appears onchain on attributed orders). */
export function getBuilderCode(): string | null {
  return process.env.POLYMARKET_BUILDER_CODE?.trim() || null;
}
