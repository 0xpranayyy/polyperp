import { NextResponse } from "next/server";
import { affiliateRoute } from "@/lib/server/affiliates/http";
import { partnerFor } from "@/lib/server/affiliates/identity";
import {
  dateRange,
  report,
  referralDetail,
} from "@/lib/server/affiliates/analytics";
import { rewardsDb } from "@/lib/server/rewards/postgres";
import { noStore } from "@/lib/server/rewards/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = affiliateRoute(async (req, address) => {
  const db = await rewardsDb(),
    partnerId = await partnerFor(db, address),
    q = req.nextUrl.searchParams;
  if (q.has("referralId"))
    return NextResponse.json(
      await referralDetail(db, partnerId, Number(q.get("referralId"))),
      { headers: noStore },
    );
  return NextResponse.json(
    await report(db, partnerId, {
      ...dateRange(q.get("from"), q.get("to")),
      campaignId: Number(q.get("campaignId")) || undefined,
      page: Number(q.get("page")) || 1,
      search: q.get("q") ?? "",
      sort: q.get("sort") ?? "",
    }),
    { headers: noStore },
  );
});
