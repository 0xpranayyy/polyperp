import { NextResponse } from "next/server";
import { affiliateRoute } from "@/lib/server/affiliates/http";
import { claimReferral } from "@/lib/server/affiliates/identity";
import { rewardsDb } from "@/lib/server/rewards/postgres";
import { KOL_COOKIE } from "@/lib/server/kol-attribution";
import { requireBetaApi } from "@/lib/server/beta/http";
import { noStore } from "@/lib/server/rewards/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = affiliateRoute(async (req, address) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const userId = beta.userId;
  const result = await claimReferral(
    await rewardsDb(),
    userId,
    address,
    req.cookies.get(KOL_COOKIE)?.value,
  );
  return NextResponse.json(result, { headers: noStore });
});
