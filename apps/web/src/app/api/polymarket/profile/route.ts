import { NextResponse, type NextRequest } from 'next/server';
import { rateLimited } from '@/lib/server/rate-limit';
import { resolvePolymarketProfileImage, resolvePolymarketUsername, type GammaPublicProfile } from '@/lib/polymarket-profile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const noStore = { 'Cache-Control': 'no-store' };
const clientIp = (req: NextRequest) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';

async function getProfile(address: string): Promise<GammaPublicProfile | null> {
  const url = new URL('https://gamma-api.polymarket.com/public-profile');
  url.searchParams.set('address', address);
  const response = await fetch(url, { next: { revalidate: 300 }, signal: AbortSignal.timeout(5_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Gamma profile returned ${response.status}`);
  const profile = await response.json() as GammaPublicProfile;
  return profile && typeof profile === 'object' ? profile : null;
}

function profileData(profile: GammaPublicProfile | null, account: string) {
  return profile ? {
    imageUrl: resolvePolymarketProfileImage(profile, account),
    username: resolvePolymarketUsername(profile, account),
  } : { imageUrl: null, username: null };
}

export async function GET(req: NextRequest) {
  if (await rateLimited(`polymarket-profile:${clientIp(req)}`, 60)) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
  }

  const signer = req.nextUrl.searchParams.get('signer') ?? '';
  const account = req.nextUrl.searchParams.get('account') ?? '';
  if (!ADDRESS.test(signer) || !ADDRESS.test(account)) {
    return NextResponse.json({ error: 'invalid_address' }, { status: 400, headers: noStore });
  }

  try {
    // The mapped Perps account is signer-scoped in PerpsX storage. Accept both
    // image and username only when Gamma returns that exact proxy wallet.
    if (account.toLowerCase() !== signer.toLowerCase()) {
      const accountProfile = await getProfile(account);
      if (accountProfile) {
        return NextResponse.json(
          profileData(accountProfile, account),
          { headers: { 'Cache-Control': 'private, max-age=300' } },
        );
      }
      const signerProfile = await getProfile(signer);
      return NextResponse.json(
        profileData(signerProfile, account),
        { headers: { 'Cache-Control': 'private, max-age=300' } },
      );
    }

    const profile = await getProfile(signer);
    return NextResponse.json(
      profileData(profile, account),
      { headers: { 'Cache-Control': 'private, max-age=300' } },
    );
  } catch {
    return NextResponse.json({ error: 'profile_unavailable' }, { status: 503, headers: noStore });
  }
}
