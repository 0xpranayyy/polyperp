import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
const mock = vi.hoisted(() => ({
  session: vi.fn(),
  db: vi.fn(),
  partner: vi.fn(),
  report: vi.fn(),
  detail: vi.fn(),
  gate: vi.fn(),
  claim: vi.fn(),
  beta: vi.fn(),
  rate: vi.fn(),
}));
vi.mock("../rewards/http", async () => ({
  ...(await vi.importActual<typeof import("../rewards/http")>(
    "../rewards/http",
  )),
  requireSession: mock.session,
}));
vi.mock("../rewards/postgres", () => ({ rewardsDb: mock.db }));
vi.mock("../rate-limit", () => ({ rateLimited: mock.rate }));
vi.mock("../admin/auth", () => ({ gateAdmin: mock.gate }));
vi.mock("../beta/http", () => ({ requireBetaApi: mock.beta }));
vi.mock("./identity", () => ({
  enabled: () => process.env.AFFILIATES_ENABLED === "true",
  partnerFor: mock.partner,
  claimReferral: mock.claim,
}));
vi.mock("./analytics", async () => ({
  ...(await vi.importActual<typeof import("./analytics")>("./analytics")),
  report: mock.report,
  referralDetail: mock.detail,
}));
import { GET } from "@/app/api/affiliates/route";
import { POST as claim } from "@/app/api/affiliates/claim/route";
import {
  GET as adminRead,
  POST as adminWrite,
} from "@/app/api/admin/affiliates/route";
import { RewardsError } from "../rewards/service";
beforeEach(() => {
  vi.clearAllMocks();
  process.env.AFFILIATES_ENABLED = "true";
  mock.session.mockResolvedValue("0x" + "a".repeat(40));
  mock.partner.mockResolvedValue(1);
  mock.db.mockResolvedValue({ query: vi.fn() });
  mock.report.mockResolvedValue({ partner: { id: 1 } });
  mock.rate.mockResolvedValue(false);
  mock.gate.mockResolvedValue({
    ok: false,
    response: NextResponse.json({ error: "forbidden" }, { status: 403 }),
  });
  mock.beta.mockResolvedValue({ ok: true, userId: "verified-platform-user" });
  mock.claim.mockResolvedValue({ status: "verified" });
});
describe("affiliate HTTP authorization", () => {
  it("does no database or authentication work when disabled", async () => {
    process.env.AFFILIATES_ENABLED = "false";
    expect(
      (await GET(new NextRequest("https://perpsx.test/api/affiliates"))).status,
    ).toBe(404);
    expect(mock.session).not.toHaveBeenCalled();
    expect(mock.db).not.toHaveBeenCalled();
  });
  it("rejects unsigned access before obtaining affiliate data", async () => {
    mock.session.mockRejectedValue(new RewardsError("unauthenticated", 401));
    expect(
      (await GET(new NextRequest("https://perpsx.test/api/affiliates"))).status,
    ).toBe(401);
    expect(mock.db).not.toHaveBeenCalled();
  });
  it("ignores a caller-selected partner identity on the affiliate endpoint", async () => {
    const r = await GET(
      new NextRequest("https://perpsx.test/api/affiliates?partnerId=999"),
    );
    expect(r.status).toBe(200);
    expect(mock.report).toHaveBeenCalledWith(
      expect.anything(),
      1,
      expect.anything(),
    );
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("scopes individual analytics to the authenticated partner", async () => {
    mock.detail.mockRejectedValue(new RewardsError("referral_not_found", 404));
    expect(
      (
        await GET(
          new NextRequest(
            "https://perpsx.test/api/affiliates?partnerId=999&referralId=777",
          ),
        )
      ).status,
    ).toBe(404);
    expect(mock.detail).toHaveBeenCalledWith(expect.anything(), 1, 777);
  });
  it("requires admin access for comparisons and operator role for changes", async () => {
    expect(
      (
        await adminRead(
          new NextRequest("https://perpsx.test/api/admin/affiliates"),
        )
      ).status,
    ).toBe(403);
    const req = new NextRequest("https://perpsx.test/api/admin/affiliates", {
      method: "POST",
      headers: { origin: "https://perpsx.test", host: "perpsx.test" },
      body: "{}",
    });
    expect((await adminWrite(req)).status).toBe(403);
    expect(mock.gate).toHaveBeenCalledWith(req, "operator");
    expect(mock.db).not.toHaveBeenCalled();
  });
  it("rejects cross-origin mutations before reading identity or writing evidence", async () => {
    const req = new NextRequest("https://perpsx.test/api/affiliates/claim", {
      method: "POST",
      headers: { origin: "https://evil.test", host: "perpsx.test" },
    });
    expect((await claim(req)).status).toBe(403);
    expect(mock.claim).not.toHaveBeenCalled();
  });
  it("takes both user and wallet identity from authenticated cookies, ignoring the body", async () => {
    const req = new NextRequest("https://perpsx.test/api/affiliates/claim", {
      method: "POST",
      headers: {
        origin: "https://perpsx.test",
        host: "perpsx.test",
        cookie: "px_kol_first_touch=signed-cookie",
      },
      body: JSON.stringify({ address: "attacker", userId: "attacker" }),
    });
    expect((await claim(req)).status).toBe(200);
    expect(mock.claim).toHaveBeenCalledWith(
      expect.anything(),
      "verified-platform-user",
      "0x" + "a".repeat(40),
      "signed-cookie",
    );
  });
  it("rate limits affiliate queries", async () => {
    mock.rate.mockResolvedValue(true);
    expect(
      (await GET(new NextRequest("https://perpsx.test/api/affiliates"))).status,
    ).toBe(429);
    expect(mock.db).not.toHaveBeenCalled();
  });
});
