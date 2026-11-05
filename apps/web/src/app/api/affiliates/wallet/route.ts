import { NextResponse } from "next/server";
import type { Hex } from "viem";
import { affiliateRoute } from "@/lib/server/affiliates/http";
import {
  walletChallenge,
  verifyWallet,
  referralWalletChallenge,
  associateReferralWallet,
} from "@/lib/server/affiliates/identity";
import { rewardsDb } from "@/lib/server/rewards/postgres";
import { noStore, readJson } from "@/lib/server/rewards/http";
import { requireBetaApi } from "@/lib/server/beta/http";
import { RewardsError } from "@/lib/server/rewards/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = affiliateRoute(async (req, address) => {
  const body = await readJson(req),
    db = await rewardsDb();
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const userId = beta.userId;
  if (body.action === "associate_challenge")
    return NextResponse.json(
      await referralWalletChallenge(db, userId, address, req.nextUrl.origin),
      { headers: noStore },
    );
  if (body.action === "challenge")
    return NextResponse.json(
      await walletChallenge(db, address, req.nextUrl.origin),
      { headers: noStore },
    );
  if (
    !["verify", "associate_verify"].includes(String(body.action)) ||
    typeof body.nonce !== "string" ||
    !/^[a-f0-9]{64}$/.test(body.nonce) ||
    typeof body.signature !== "string" ||
    !/^0x[0-9a-fA-F]{2,10000}$/.test(body.signature)
  )
    throw new RewardsError("invalid_verification", 400);
  if (body.action === "associate_verify")
    return NextResponse.json(
      {
        referralId: await associateReferralWallet(
          db,
          userId,
          address,
          body.nonce,
          body.signature as Hex,
        ),
      },
      { headers: noStore },
    );
  return NextResponse.json(
    {
      partnerId: await verifyWallet(
        db,
        address,
        body.nonce,
        body.signature as Hex,
        undefined,
        userId,
      ),
    },
    { headers: noStore },
  );
});
