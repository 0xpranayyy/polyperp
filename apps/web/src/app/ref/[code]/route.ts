import { NextResponse, type NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Branded KOL link alias; `/r/:code` remains the canonical tracked endpoint. */
export async function GET(req: NextRequest, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const target = req.nextUrl.clone();
  target.pathname = `/r/${encodeURIComponent(code)}`;
  return NextResponse.redirect(target, 302);
}
