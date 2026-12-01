import { NextResponse, type NextRequest } from 'next/server';
import { geoAccess, operatorGeoAccess } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Report the requester's Perps eligibility without exposing their IP address. */
export function GET(req: NextRequest) {
  const country = req.headers.get('x-vercel-ip-country')
    ?? (process.env.NODE_ENV !== 'production' || !process.env.VERCEL ? process.env.GEO_DEV_COUNTRY : null);
  const region = req.headers.get('x-vercel-ip-country-region');
  const access = geoAccess(country, region);
  const operatorAccess = operatorGeoAccess(country, region);
  return NextResponse.json({ access: access === 'unknown' && process.env.NODE_ENV !== 'production' ? 'allowed' : access, operatorAccess }, {
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  });
}
