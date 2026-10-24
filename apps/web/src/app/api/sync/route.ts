import { NextResponse } from 'next/server';
import { noStore, readJson, requireSession, sessionAddress } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { rateLimited, syncRoute } from '@/lib/server/sync/http';
import { MAX_VALUE_BYTES, deletePrefs, getPrefs, isSyncKey, putPref } from '@/lib/server/sync/prefs';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The signed-in wallet's synced preferences, or `address: null` when signed out. */
export const GET = syncRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const address = await sessionAddress(req);
  if (!address) return NextResponse.json({ address: null }, { headers: noStore });
  if (await rateLimited(address)) throw new RewardsError('rate_limited', 429);
  return NextResponse.json({ address, prefs: await getPrefs(await rewardsDb(), address) }, { headers: noStore });
});

/** Store one preference: `{ key, value, updatedAt }`. Older writes are ignored. */
export const PUT = syncRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  if (await rateLimited(address)) throw new RewardsError('rate_limited', 429);
  const body = await readJson(req);
  const updatedAt = Number(body.updatedAt);
  if (!isSyncKey(body.key) || body.value === undefined) throw new RewardsError('invalid_body', 400);
  if (!Number.isFinite(updatedAt) || updatedAt <= 0 || updatedAt > Date.now() + 5 * 60_000) throw new RewardsError('invalid_timestamp', 400);
  if (JSON.stringify(body.value).length > MAX_VALUE_BYTES) throw new RewardsError('value_too_large', 413);
  const stored = await putPref(await rewardsDb(), address, body.key, body.value, Math.floor(updatedAt));
  return NextResponse.json({ key: body.key, ...stored }, { headers: noStore });
});

/** Delete everything this wallet has synced. */
export const DELETE = syncRoute(async (req) => {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  await deletePrefs(await rewardsDb(), address);
  return NextResponse.json({ ok: true }, { headers: noStore });
});
