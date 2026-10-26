export interface GammaPublicProfile {
  proxyWallet?: unknown;
  profileImage?: unknown;
  profileImageOptimized?: unknown;
  pseudonym?: unknown;
  displayUsernamePublic?: unknown;
}

/** A public username is only trusted when Polymarket exposes it for this exact proxy account. */
export function resolvePolymarketUsername(profile: GammaPublicProfile, expectedProxyWallet: string): string | null {
  const proxyWallet = typeof profile.proxyWallet === 'string' ? profile.proxyWallet.toLowerCase() : '';
  if (proxyWallet !== expectedProxyWallet.toLowerCase() || profile.displayUsernamePublic !== true) return null;
  if (typeof profile.pseudonym !== 'string') return null;
  const name = profile.pseudonym.trim().replace(/^@+/, '');
  if (!name || name.length > 32 || !/^[\p{L}\p{N}_.-]+$/u.test(name)) return null;
  return `@${name}`;
}

function imageValue(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Use the optimized Polymarket image when available, but only trust an image
 * from the profile lookup associated with the expected mapped account.
 */
export function resolvePolymarketProfileImage(
  profile: GammaPublicProfile,
  expectedProxyWallet?: string,
): string | null {
  if (expectedProxyWallet) {
    const proxyWallet = typeof profile.proxyWallet === 'string' ? profile.proxyWallet.toLowerCase() : '';
    if (proxyWallet !== expectedProxyWallet.toLowerCase()) return null;
  }

  const optimized = profile.profileImageOptimized;
  const optimizedUrl = typeof optimized === 'string'
    ? imageValue(optimized)
    : optimized && typeof optimized === 'object'
      ? imageValue((optimized as { imageUrlOptimized?: unknown }).imageUrlOptimized)
      : null;

  return optimizedUrl ?? imageValue(profile.profileImage);
}
