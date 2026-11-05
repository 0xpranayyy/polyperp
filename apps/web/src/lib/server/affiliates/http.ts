import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, noStore, requireSession } from "../rewards/http";
import { RewardsError } from "../rewards/service";
import { AffiliateError } from "./errors";
import { enabled } from "./identity";
import { rateLimited } from "../rate-limit";
export function affiliateRoute(
  fn: (req: NextRequest, address: string) => Promise<NextResponse>,
) {
  return async (req: NextRequest) => {
    if (!enabled())
      return NextResponse.json(
        { error: "not_found" },
        { status: 404, headers: noStore },
      );
    try {
      if (req.method !== "GET") assertSameOrigin(req);
      const address = await requireSession(req);
      if (await rateLimited(`affiliate:${address}`, 60))
        throw new RewardsError("rate_limited", 429);
      return await fn(req, address);
    } catch (e) {
      if (e instanceof RewardsError || e instanceof AffiliateError)
        return NextResponse.json(
          { error: e.code },
          { status: e.status, headers: noStore },
        );
      const code = (e as { code?: string })?.code;
      if (code === "23505")
        return NextResponse.json(
          { error: "identity_or_code_in_use" },
          { status: 409, headers: noStore },
        );
      console.error("[affiliate]", { code: code ?? "internal" });
      return NextResponse.json(
        {
          error:
            code === "42P01"
              ? "affiliate_migration_required"
              : "affiliate_unavailable",
        },
        { status: 503, headers: noStore },
      );
    }
  };
}
