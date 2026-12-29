import { NextResponse, type NextRequest } from 'next/server';
import { betaErrorResponse, betaNoStore, requireBetaApi } from '@/lib/server/beta/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { assertSameOrigin } from '@/lib/server/rewards/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const wallet = (value: unknown) => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value);

/** Per-user registry of PerpsX proxy addresses; credentials are never stored. */
export async function GET(req: NextRequest) {
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  const rawAccount = req.nextUrl.searchParams.get('accountWallet');
  const account = rawAccount?.toLowerCase();
  if (account && !wallet(account)) return NextResponse.json({ error: 'invalid_account' }, { status: 400, headers: betaNoStore });
  try {
    const db = await rewardsDb();
    const rows = account ? await db.query<{
      account_wallet: string; proxy: string; expires_at: string; revoked_at: string | null; created_at: string;
    }>(`select account_wallet, proxy, expires_at, revoked_at, created_at
        from perpsx_trading_sessions
        where user_id = $1 and account_wallet = $2
        order by account_wallet, expires_at desc, created_at desc`, [auth.userId, account])
      : await db.query<{
        account_wallet: string; proxy: string; expires_at: string; revoked_at: string | null; created_at: string;
      }>(`select account_wallet, proxy, expires_at, revoked_at, created_at
          from perpsx_trading_sessions
          where user_id = $1
          order by account_wallet, expires_at desc, created_at desc`, [auth.userId]);
    return NextResponse.json({ sessions: rows.map((row) => ({
      accountWallet: row.account_wallet,
      proxy: row.proxy,
      expiresAt: new Date(row.expires_at).getTime(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).getTime() : null,
    })) }, { headers: betaNoStore });
  } catch (error) {
    return betaErrorResponse(error);
  }
}

/** Record a created session or mark a signed revocation. */
export async function POST(req: NextRequest) {
  try { assertSameOrigin(req); } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    return betaErrorResponse(error);
  }
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json() as Record<string, unknown>;
    const account = typeof body.accountWallet === 'string' ? body.accountWallet.toLowerCase() : '';
    const proxy = typeof body.proxy === 'string' ? body.proxy.toLowerCase() : '';
    if (!wallet(account) || !wallet(proxy)) throw new RewardsError('invalid_session', 400);
    if (body.action === 'revoked') {
      await (await rewardsDb()).query(
        `update perpsx_trading_sessions set revoked_at = now(), updated_at = now()
         where user_id = $1 and account_wallet = $2 and proxy = $3`, [auth.userId, account, proxy]);
      return NextResponse.json({ ok: true }, { headers: betaNoStore });
    }
    const expiresAt = Number(body.expiresAt);
    if (body.action !== 'register' || body.label !== 'polyperp-web' || !Number.isFinite(expiresAt)
      || expiresAt < Date.now() - 60_000 || expiresAt > Date.now() + 8 * 24 * 60 * 60 * 1000) {
      throw new RewardsError('invalid_session', 400);
    }
    await (await rewardsDb()).query(
      `insert into perpsx_trading_sessions (user_id, account_wallet, proxy, label, expires_at)
       values ($1, $2, $3, 'polyperp-web', to_timestamp($4 / 1000.0))
       on conflict (user_id, account_wallet, proxy) do update
         set expires_at = excluded.expires_at, revoked_at = null, updated_at = now()`,
      [auth.userId, account, proxy, expiresAt]);
    return NextResponse.json({ ok: true }, { headers: betaNoStore });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: betaNoStore });
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    return betaErrorResponse(error);
  }
}
