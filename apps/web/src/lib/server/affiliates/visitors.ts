import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import type { Db } from "../rewards/db";
export const VISITOR_COOKIE = "px_aff_visitor";
export async function recordVisitor(db: Db, linkId: number, raw?: string) {
  const secret = process.env.REWARDS_JWT_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("visitor_key_unavailable");
  const visitor =
    raw && /^[a-f0-9]{64}$/.test(raw) ? raw : randomBytes(32).toString("hex");
  const hash = createHmac("sha256", secret)
    .update("affiliate-browser-v1:")
    .update(visitor)
    .digest("hex");
  await db.query(
    "insert into affiliate_visitors(link_id,visitor,day) values($1,$2,(now() at time zone 'UTC')::date) on conflict do nothing",
    [linkId, hash],
  );
  return visitor;
}
