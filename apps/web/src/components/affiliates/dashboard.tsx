"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Download,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
  BarChart3,
  Target,
  Link2,
} from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { usePolymarketWalletClient } from "@/hooks/use-polymarket-wallet-client";
import { useCloudSync } from "@/lib/cloud-sync";
import { downloadCsv } from "@/lib/csv";
import type { report } from "@/lib/server/affiliates/analytics";

type Row = Record<string, unknown>;
type Data = Awaited<ReturnType<typeof report>> & {
  partners?: Row[];
  creators?: Row[];
  reviews?: Row[];
  audit?: Row[];
  failures?: Row[];
  rules?: Row[];
  wallets?: Row[];
};
const tabs = [
  "Overview",
  "Links & codes",
  "Referrals",
  "Money movement",
  "Trading activity",
  "Targets",
  "Earnings",
  "Reports",
  "Wallet settings",
];
const label = (s: string) => s.replace(/_/g, " ");
const show = (v: unknown): string =>
  v === null || v === undefined
    ? "—"
    : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);
const short = (v: unknown) => {
  const s = show(v);
  return s.length > 70 ? s.slice(0, 67) + "…" : s;
};
function Table({
  rows,
  columns,
  onSelect,
}: {
  rows: Row[];
  columns: string[];
  onSelect?: (row: Row) => void;
}) {
  return rows.length ? (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[550px] text-left text-sm">
        <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-text-muted">
          <tr>
            {columns.map((c) => (
              <th className="p-3 font-medium" key={c}>
                {label(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={show(r.id ?? i)}
              className="border-t border-border hover:bg-white/[0.025]"
            >
              {columns.map((c, j) => (
                <td className="p-3 tabular-nums" key={c}>
                  {j === 0 && onSelect ? (
                    <button
                      className="text-accent underline underline-offset-4"
                      onClick={() => onSelect(r)}
                    >
                      {short(r[c])}
                    </button>
                  ) : (
                    short(r[c])
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <div className="rounded-xl border border-dashed border-border p-10 text-center text-text-muted">
      No records for this selection.
    </div>
  );
}
function Series({ rows }: { rows: Row[] }) {
  const points = rows.filter((r) => r.kind === "fill" && r.asset === "pUSD");
  if (!points.length)
    return (
      <p className="py-12 text-center text-sm text-text-muted">
        Executed fill history will appear after verified receipts arrive.
      </p>
    );
  const max = Math.max(1, ...points.map((r) => Number(r.amount))),
    w = 700,
    h = 150;
  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h + 30}`}
        role="img"
        aria-label="Daily attributed executed volume in pUSD"
        className="w-full min-w-[300px]"
      >
        {points.map((p, i) => {
          const bh = (Number(p.amount) / max) * h;
          return (
            <g key={show(p.day)}>
              <rect
                x={(i * w) / points.length + 2}
                y={h - bh}
                width={Math.max(1, w / points.length - 4)}
                height={Math.max(1, bh)}
                rx="2"
                fill="var(--color-accent, #ccff00)"
              >
                <title>
                  {show(p.day)}: {show(p.amount)} pUSD
                </title>
              </rect>
              {(i === 0 || i === points.length - 1) && (
                <text
                  x={(i * w) / points.length + 2}
                  y={h + 22}
                  fill="#888"
                  fontSize="11"
                >
                  {show(p.day).slice(5, 10)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="text-xs text-text-muted">
        Hover a bar for its exact amount. Chart scale uses approximate display
        values; exports preserve decimals.
      </p>
    </div>
  );
}
async function api(url: string, body?: Row) {
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(label(data.error ?? `HTTP ${r.status}`));
  return data;
}
const initDates = () => ({
  from: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  to: new Date().toISOString().slice(0, 10),
});
export function AffiliateDashboard({
  admin = false,
  operator = false,
}: {
  admin?: boolean;
  operator?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null),
    [partners, setPartners] = useState<Row[]>([]),
    [creators, setCreators] = useState<Row[]>([]);
  const [partner, setPartner] = useState(""),
    [campaign, setCampaign] = useState(""),
    [range, setRange] = useState(initDates),
    [tab, setTab] = useState("Overview");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState("newest");
  const [detail, setDetail] = useState<{
    referral: Row;
    summary: Row[];
    history: Row[];
    days: Row[];
    activity: Row;
  } | null>(null);
  const { address, walletClient } = usePolymarketWalletClient(),
    signIn = useCloudSync((s) => s.signIn);
  const base = admin ? "/api/admin/affiliates" : "/api/affiliates";
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const q = new URLSearchParams({
        from: range.from + "T00:00:00Z",
        to: new Date(
          Date.parse(range.to + "T00:00:00Z") + 86400000,
        ).toISOString(),
        page: String(page),
        q: search,
        sort,
      });
      if (admin && partner) q.set("partnerId", partner);
      if (campaign) q.set("campaignId", campaign);
      const d = await api(`${base}?${q}`);
      if (admin) {
        setPartners(d.partners ?? []);
        setCreators(d.creators ?? []);
      }
      setData(d.partner ? d : null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load affiliate records",
      );
      setData(null);
    } finally {
      setBusy(false);
    }
  }, [admin, base, campaign, page, partner, range, search, sort]);
  useEffect(() => {
    void load();
  }, [load]);
  const connect = async () => {
    if (!walletClient || !address) return;
    setBusy(true);
    try {
      await signIn(walletClient, address);
      await load();
    } catch (e) {
      setError(show((e as Error).message));
    } finally {
      setBusy(false);
    }
  };
  const verify = async (associate = false) => {
    if (!walletClient || !address) return;
    setBusy(true);
    try {
      await signIn(walletClient, address);
      const c = await api("/api/affiliates/wallet", {
        action: associate ? "associate_challenge" : "challenge",
      });
      const signature = await walletClient.signMessage({
        account: address as `0x${string}`,
        message: c.message,
      });
      await api("/api/affiliates/wallet", {
        action: associate ? "associate_verify" : "verify",
        nonce: c.nonce,
        signature,
      });
      setNotice(
        associate
          ? "Additional referral wallet verified. No extra referral credit was created."
          : "Wallet ownership verified. An operator must activate your partner account.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const selectReferral = async (r: Row) => {
    try {
      const q = new URLSearchParams({ referralId: show(r.id) });
      if (admin) q.set("partnerId", partner);
      setDetail(await api(`${base}?${q}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const exportRows = (name: string, rows: Row[]) => {
    const cols = rows.length ? Object.keys(rows[0]) : ["no_records"];
    downloadCsv(
      `perpsx-${name}-${range.from}-${range.to}.csv`,
      cols,
      rows.map((r) =>
        cols.map((c) => {
          const v = show(r[c]);
          return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
        }),
      ),
    );
  };
  const total = (kind: string) =>
    data?.totals.find((r) => r.kind === kind && r.asset === "pUSD");
  const count = Number(data?.funnel?.lifetime_verified ?? 0),
    active = Number(data?.funnel?.active_traders ?? 0);
  const ratio = (n: unknown, d: number) =>
    d ? `${((Number(n) / d) * 100).toFixed(1)}%` : "—";
  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-2 text-xs uppercase tracking-[0.2em] text-accent">
            PerpsX · Partner intelligence
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {admin
              ? "Affiliate intelligence"
              : show(data?.partner?.name ?? "Your partner workspace")}
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            Verified acquisition. Auditable activity. Measured performance.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void connect()}
            disabled={busy || !walletClient}
          >
            Sign in with wallet
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void load()}
            disabled={busy}
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm"
        >
          {error}.{" "}
          <button onClick={() => void load()} className="underline">
            Retry
          </button>
          {/access denied|sign in|unauthenticated/.test(error) && (
            <p className="mt-2">
              Connect your invited wallet, sign in, then verify it in Wallet
              settings.
            </p>
          )}
        </div>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-accent/20 p-4 text-sm"
        >
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-white/[0.02] p-4">
        {admin && (
          <label className="text-xs text-text-muted">
            Partner
            <select
              className="mt-1 block rounded-lg border border-border bg-background p-2 text-sm"
              value={partner}
              onChange={(e) => {
                setPartner(e.target.value);
                setCampaign("");
                setPage(1);
                setDetail(null);
              }}
            >
              <option value="">Select partner</option>
              {partners.map((p) => (
                <option key={show(p.id)} value={show(p.id)}>
                  {show(p.name)} · {show(p.status)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-xs text-text-muted">
          From (UTC)
          <input
            aria-label="From date UTC"
            type="date"
            className="mt-1 block rounded-lg border border-border bg-background p-2"
            value={range.from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
          />
        </label>
        <label className="text-xs text-text-muted">
          Through (UTC)
          <input
            aria-label="Through date UTC"
            type="date"
            className="mt-1 block rounded-lg border border-border bg-background p-2"
            value={range.to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
          />
        </label>
        <label className="text-xs text-text-muted">
          Campaign
          <select
            className="mt-1 block rounded-lg border border-border bg-background p-2 text-sm"
            value={campaign}
            onChange={(e) => {
              setCampaign(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All campaigns</option>
            {data?.campaigns.map((c) => (
              <option key={show(c.id)} value={show(c.id)}>
                {show(c.name)}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <p className="ml-auto text-xs text-text-muted">
            Updated {new Date(data.generatedAt).toLocaleTimeString()} · UTC
            records
          </p>
        )}
      </div>
      <nav
        aria-label="Affiliate dashboard sections"
        className="flex gap-1 overflow-x-auto border-b border-border pb-2"
      >
        {[...tabs, ...(admin ? ["Reviews & health", "Operations"] : [])].map(
          (t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                setDetail(null);
              }}
              aria-current={tab === t ? "page" : undefined}
              className={`shrink-0 rounded-lg px-4 py-2 text-sm ${tab === t ? "bg-accent/10 text-accent" : "text-text-muted hover:text-text"}`}
            >
              {t}
            </button>
          ),
        )}
      </nav>
      {busy && (
        <p role="status" className="animate-pulse text-sm text-text-muted">
          Loading verified records…
        </p>
      )}
      {tab === "Wallet settings" && (
        <Card>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-medium">
            <ShieldCheck size={18} />
            Verify your invited wallet
          </h2>
          <p className="mb-4 max-w-2xl text-sm text-text-muted">
            An operator invites each partner wallet. Sign the single-use
            challenge to prove ownership, then await activation. Each additional
            wallet must verify separately. {address && `Connected: ${address}`}
          </p>
          <Button
            onClick={() => void verify(false)}
            disabled={busy || !walletClient}
          >
            Verify wallet ownership
          </Button>
          <Button
            className="ml-3"
            variant="ghost"
            onClick={() => void verify(true)}
            disabled={busy || !walletClient}
          >
            Associate owned referral wallet
          </Button>
          <p className="mt-4 text-xs text-text-muted">
            Referred users can associate an additional wallet after signing in
            to the same PerpsX account. Previously established wallets and
            partner wallets cannot acquire new referral credit.
          </p>
        </Card>
      )}
      {admin && tab === "Operations" && operator && (
        <OperationForm
          partnerId={partner}
          creators={creators}
          onDone={async () => {
            setNotice("Change recorded in the audit log.");
            await load();
          }}
        />
      )}
      {admin && tab === "Operations" && !operator && (
        <p className="text-text-muted">
          An operator wallet is required to change partner records.
        </p>
      )}
      {!data && !busy && tab !== "Wallet settings" && tab !== "Operations" && (
        <Card>
          <p className="py-10 text-center text-text-muted">
            {admin
              ? "Select a partner, or onboard an existing KOL from Operations."
              : "Your workspace appears after wallet verification and partner activation."}
          </p>
          {admin && (
            <Table
              rows={partners}
              columns={[
                "id",
                "name",
                "status",
                "new_verified",
                "active_traders",
                "executed_volume_pusd",
                "builder_fees_pusd",
              ]}
              onSelect={(r) => setPartner(show(r.id))}
            />
          )}
        </Card>
      )}
      {data && (
        <>
          {!data.receiptMetricsReady && (
            <p
              role="status"
              className="rounded-xl border border-amber-500/30 p-3 text-sm text-amber-200"
            >
              Receipt coverage is unavailable or stale. Tables show retained
              source records; they do not certify complete trading history.
            </p>
          )}
          <div className="rounded-xl border border-border p-3 text-xs text-text-muted">
            Coverage: builder-attributed executed fills only. Missing financial
            sources are unavailable. Link clicks include repeats and bots;
            unique visitor counts represent anonymous browsers, not people.
            Forecasts are illustrative linear estimates with high uncertainty.
          </div>
          {tab === "Overview" && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    icon: Users,
                    label: "Lifetime verified referrals",
                    v: show(data.funnel?.lifetime_verified),
                  },
                  {
                    icon: BarChart3,
                    label: "Executed volume · pUSD",
                    v: data.receiptMetricsReady
                      ? show(total("fill")?.amount ?? "0")
                      : "Unavailable",
                  },
                  {
                    icon: Wallet,
                    label: "Builder fees · pUSD",
                    v: data.receiptMetricsReady
                      ? show(total("fill")?.builder_fees ?? "0")
                      : "Unavailable",
                  },
                  {
                    icon: Target,
                    label: "Active traders in range",
                    v: show(data.funnel?.active_traders),
                  },
                ].map((t) => (
                  <Card key={t.label}>
                    <div className="mb-6 flex justify-between text-text-muted">
                      <span className="text-xs uppercase tracking-wide">
                        {t.label}
                      </span>
                      <t.icon size={17} />
                    </div>
                    <div className="break-all text-2xl font-semibold tabular-nums">
                      {t.v}
                    </div>
                  </Card>
                ))}
              </div>
              <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
                <Card>
                  <h2 className="mb-5 text-lg font-medium">
                    Executed activity
                  </h2>
                  <Series rows={data.daily} />
                </Card>
                <Card>
                  <h2 className="mb-5 text-lg font-medium">Referral quality</h2>
                  <dl className="space-y-5 text-sm">
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-muted">Code applications</dt>
                      <dd>{show(data.codeUsage?.applications)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-muted">
                        Observed registrations
                      </dt>
                      <dd>{show(data.registrations?.registrations)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-muted">
                        Registration → verified
                      </dt>
                      <dd>
                        {ratio(
                          data.funnel?.new_verified,
                          Number(data.registrations?.registrations ?? 0),
                        )}
                      </dd>
                    </div>
                    {[
                      ["Recorded click requests", show(data.clicks?.clicks)],
                      ["Unique referral browsers", show(data.uniqueVisitors)],
                      ["New verified users", show(data.funnel?.new_verified)],
                      [
                        "Active share of lifetime referrals",
                        ratio(active, count),
                      ],
                      [
                        "First-time traders",
                        show(data.funnel?.first_time_traders),
                      ],
                      [
                        "Depositors in range",
                        data.financialCoverage.length
                          ? show(data.funnel?.depositors)
                          : "Unavailable",
                      ],
                    ].map(([k, v]) => (
                      <div className="flex justify-between gap-2" key={k}>
                        <dt className="text-text-muted">{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              </div>
              <Card>
                <h2 className="mb-4 text-lg font-medium">
                  Lifetime retained activity
                </h2>
                <Table
                  rows={data.lifetimeTotals}
                  columns={[
                    "kind",
                    "asset",
                    "events",
                    "amount",
                    "fees",
                    "builder_fees",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 text-lg font-medium">Cohort retention</h2>
                <p className="mb-4 text-xs text-text-muted">
                  Trading on the exact UTC cohort day; immature users are
                  excluded from the denominator.
                </p>
                <Table
                  rows={data.retention}
                  columns={["days", "mature", "retained"]}
                />
              </Card>
            </>
          )}
          {tab === "Links & codes" && (
            <div className="grid gap-4 md:grid-cols-2">
              {data.campaigns.map((c) => (
                <Card key={show(c.id)}>
                  <h2 className="mb-1 font-medium">{show(c.name)}</h2>
                  <p className="mb-4 text-xs text-text-muted">
                    {show(c.status)}
                  </p>
                  {(
                    c.links as {
                      id: number;
                      code: string;
                      displayCode?: string;
                      label: string;
                      active: boolean;
                    }[]
                  ).map((l) => (
                    <div
                      key={l.id}
                      className="mb-3 rounded-lg border border-border p-3"
                    >
                      <p className="mb-2 text-sm">
                        {l.label} · {l.active ? "Active" : "Paused"}
                      </p>
                      <Link
                        className="inline-flex items-center gap-2 break-all text-sm text-accent"
                        href={`/ref/${l.displayCode ?? l.code}`}
                      >
                        <Link2 size={14} />
                        {`/ref/${l.displayCode ?? l.code}`}
                        <ArrowUpRight size={13} />
                      </Link>
                      <p className="mt-2 text-xs text-text-muted">
                        Code: {l.displayCode ?? l.code}
                      </p>
                      <button
                        className="mt-2 text-xs underline"
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(`${window.location.origin}/ref/${l.displayCode ?? l.code}`)
                            .then(() => setNotice("Link copied."))
                            .catch(() => setError("Could not copy link"))
                        }
                      >
                        Copy referral URL
                      </button>
                    </div>
                  ))}
                </Card>
              ))}
            </div>
          )}
          {tab === "Referrals" && (
            <Card>
              <div className="mb-4 flex flex-wrap gap-3">
                <Input
                  aria-label="Search referral ID"
                  placeholder="Search referral ID"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
                <select
                  aria-label="Sort referrals"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="rounded-lg border border-border bg-background p-2 text-sm"
                >
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="volume">Executed volume</option>
                </select>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => exportRows("referrals-page", data.referrals)}
                >
                  <Download size={14} />
                  Export page
                </Button>
              </div>
              <Table
                rows={data.referrals}
                columns={[
                  "id",
                  "campaign_id",
                  "eligibility",
                  "registered_at",
                  "fills",
                  "volume",
                  "active_days",
                  "last_trade",
                ]}
                onSelect={(r) => void selectReferral(r)}
              />
              <div className="mt-4 flex items-center gap-3">
                <Button
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <span className="text-xs">Page {page} · 50 per page</span>
                <Button
                  size="sm"
                  disabled={data.referrals.length < 50}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
              {detail && (
                <div className="mt-8 space-y-4">
                  <h2 className="font-medium">
                    Referral #{show(detail.referral.id)} · Lifetime records
                  </h2>
                  <Table
                    rows={detail.summary}
                    columns={[
                      "kind",
                      "asset",
                      "events",
                      "amount",
                      "smallest",
                      "largest",
                      "average",
                      "median",
                      "active_days",
                      "first_at",
                      "last_at",
                    ]}
                  />
                  <Table
                    rows={detail.history}
                    columns={[
                      "event_id",
                      "kind",
                      "asset",
                      "amount",
                      "fee",
                      "market",
                      "occurred_at",
                    ]}
                  />
                  <p className="text-xs text-text-muted">
                    Latest 200 source records shown. Wallets and platform
                    identities are private.
                  </p>
                </div>
              )}
            </Card>
          )}
          {tab === "Money movement" && (
            <Card>
              <h2 className="mb-4 text-lg font-medium">
                Confirmed deposits & withdrawals
              </h2>
              {data.financialCoverage.length ? (
                <Table
                  rows={data.totals.filter(
                    (r) => r.kind === "deposit" || r.kind === "withdrawal",
                  )}
                  columns={[
                    "kind",
                    "asset",
                    "events",
                    "users",
                    "amount",
                    "smallest",
                    "largest",
                    "average",
                    "first_at",
                    "last_at",
                  ]}
                />
              ) : (
                <p className="py-10 text-text-muted">
                  Unavailable. No trusted financial history source has been
                  connected. Browser funding attempts are excluded.
                </p>
              )}
            </Card>
          )}
          {tab === "Trading activity" && (
            <div className="space-y-4">
              <Card>
                <h2 className="mb-4 font-medium">Executed fills</h2>
                <Table
                  rows={data.totals.filter((r) => r.kind === "fill")}
                  columns={[
                    "asset",
                    "events",
                    "filled_orders",
                    "users",
                    "amount",
                    "smallest",
                    "largest",
                    "average",
                    "median",
                    "buy_volume",
                    "sell_volume",
                    "fees",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Quality & frequency</h2>
                <Table
                  rows={data.quality}
                  columns={[
                    "asset",
                    "volume_per_referral",
                    "volume_per_active_trader",
                    "attributable_fees",
                    "attributable_builder_fees",
                  ]}
                />
                <Table
                  rows={[data.frequency]}
                  columns={[
                    "repeat_traders",
                    "returning_traders",
                    "average_fills_per_active_trader",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Most traded markets</h2>
                <Table
                  rows={data.markets}
                  columns={["market", "asset", "fills", "volume"]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">UTC trading hours</h2>
                <Table rows={data.hours} columns={["hour", "fills"]} />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Activity calendar</h2>
                <div className="flex flex-wrap gap-1">
                  {Array.from(
                    {
                      length: Math.min(
                        366,
                        Math.max(
                          1,
                          Math.ceil(
                            (Date.parse(range.to) - Date.parse(range.from)) /
                              86400000,
                          ) + 1,
                        ),
                      ),
                    },
                    (_, i) => {
                      const day = new Date(
                          Date.parse(range.from) + i * 86400000,
                        )
                          .toISOString()
                          .slice(0, 10),
                        row = data.daily.find(
                          (d) => d.day === day && d.kind === "fill",
                        );
                      return (
                        <div
                          key={day}
                          title={`${day}: ${row ? show(row.events) : "0"} fills`}
                          className={`h-5 w-5 rounded-sm ${row ? "bg-accent/60" : "bg-white/5"}`}
                          aria-label={`${day}: ${row ? show(row.events) : "0"} fills`}
                        />
                      );
                    },
                  )}
                </div>
              </Card>
            </div>
          )}
          {tab === "Targets" && (
            <Card>
              <h2 className="mb-4 text-lg font-medium">
                Promised versus delivered
              </h2>
              <Table
                rows={data.targets}
                columns={[
                  "id",
                  "metric",
                  "asset",
                  "target",
                  "actual",
                  "achievement_percent",
                  "remaining",
                  "ends_at",
                  "completed",
                  "overdue",
                  "linear_forecast",
                  "cost_per_active_trader",
                  "roi_percent",
                ]}
              />
              <p className="mt-4 text-xs text-text-muted">
                Targets use their contract windows. Linear forecast assumes the
                observed daily rate continues; high uncertainty, no confidence
                interval. ROI uses attributed builder fees and the entered
                budget in the same asset.
              </p>
            </Card>
          )}
          {tab === "Earnings" && (
            <Card>
              <h2 className="mb-4 text-lg font-medium">
                Rewards & commissions
              </h2>
              <Table
                rows={data.rewards}
                columns={[
                  "id",
                  "rule_id",
                  "asset",
                  "amount",
                  "state",
                  "created_at",
                ]}
              />
              <p className="mt-4 text-xs text-text-muted">
                Pending amounts require source reconciliation and operator
                review. Paid status records an external payment reference; this
                dashboard never transfers funds.
              </p>
            </Card>
          )}
          {tab === "Reports" && (
            <Card>
              <h2 className="mb-4 text-lg font-medium">Historical records</h2>
              <div className="mb-5 flex flex-wrap gap-3">
                {[
                  ["daily", data.daily],
                  ["totals", data.totals],
                  ["weekly-monthly", data.periods],
                  ["lifetime", data.lifetimeTotals],
                  ["quality", data.quality],
                  ["targets", data.targets],
                  ["rewards", data.rewards],
                  ["retention", data.retention],
                ].map(([name, rows]) => (
                  <Button
                    key={name as string}
                    size="sm"
                    variant="ghost"
                    onClick={() => exportRows(name as string, rows as Row[])}
                  >
                    <Download size={14} />
                    {label(name as string)}
                  </Button>
                ))}
              </div>
              <Table
                rows={data.daily}
                columns={[
                  "day",
                  "kind",
                  "asset",
                  "events",
                  "amount",
                  "builder_fees",
                ]}
              />
            </Card>
          )}
          {admin && tab === "Reviews & health" && (
            <div className="space-y-4">
              <Card>
                <h2 className="mb-4 font-medium">
                  Review signals · not fraud verdicts
                </h2>
                <Table
                  rows={data.reviews ?? []}
                  columns={[
                    "id",
                    "category",
                    "state",
                    "evidence",
                    "created_at",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Source health</h2>
                <Table
                  rows={data.health}
                  columns={[
                    "source",
                    "last_success_at",
                    "last_error",
                    "coverage_start",
                    "coverage_end",
                  ]}
                />
                <p className="mt-4 text-sm">
                  Pending events: {show(data.queue?.pending)} · Dead letters:{" "}
                  {show(data.queue?.dead_letters)}
                </p>
                <Table
                  rows={data.failures ?? []}
                  columns={[
                    "id",
                    "source",
                    "attempts",
                    "last_error",
                    "dead_letter",
                    "next_attempt_at",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Commission agreements</h2>
                <Table
                  rows={data.rules ?? []}
                  columns={[
                    "id",
                    "kind",
                    "asset",
                    "rate_bps",
                    "threshold",
                    "reward",
                    "starts_at",
                    "ends_at",
                  ]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Partner wallets</h2>
                <Table
                  rows={data.wallets ?? []}
                  columns={["address", "verified_at"]}
                />
              </Card>
              <Card>
                <h2 className="mb-4 font-medium">Audit trail</h2>
                <Table
                  rows={data.audit ?? []}
                  columns={["at", "action", "detail"]}
                />
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const operationFields: Record<string, string[]> = {
  onboard: ["creatorId", "wallet", "kind"],
  status: ["status"],
  invite_wallet: ["wallet"],
  target: [
    "campaignId",
    "metric",
    "asset",
    "target",
    "budget",
    "startsAt",
    "endsAt",
  ],
  rule: [
    "campaignId",
    "kind",
    "asset",
    "rateBps",
    "threshold",
    "reward",
    "startsAt",
    "endsAt",
  ],
  reward: ["rewardId", "state", "reason", "payoutReference"],
  review: ["reviewId", "state", "reason"],
  referral_review: ["referralId", "decision", "reason"],
  retry_event: ["eventId"],
};
function OperationForm({
  partnerId,
  creators,
  onDone,
}: {
  partnerId: string;
  creators: Row[];
  onDone: () => Promise<void>;
}) {
  const [action, setAction] = useState("onboard"),
    [values, setValues] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const choices: Record<string, string[]> = {
    status: ["pending", "active", "paused", "closed"],
    metric: ["referrals", "volume", "active_traders", "deposits"],
    kind:
      action === "onboard"
        ? ["kol", "affiliate", "ambassador", "community", "bd"]
        : ["revenue_share", "referrals", "volume", "bonus"],
    state:
      action === "review"
        ? ["open", "dismissed", "confirmed"]
        : ["eligible", "approved", "paid", "reversed"],
    decision: ["eligible", "excluded"],
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/admin/affiliates", {
        ...Object.fromEntries(
          Object.entries(values).filter(([, v]) => v !== ""),
        ),
        action,
        partnerId,
      });
      await onDone();
      setValues({});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <h2 className="mb-2 text-lg font-medium">Partner operations</h2>
      <p className="mb-5 text-sm text-text-muted">
        Changes are audited. Create the KOL and its campaign in the existing
        KOLs section first. Rules and targets are immutable; create a new
        agreement for a new contract window.
      </p>
      <form onSubmit={(e) => void submit(e)} className="max-w-3xl space-y-4">
        <label className="block text-sm">
          Action
          <select
            className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setValues({});
            }}
          >
            {Object.keys(operationFields).map((a) => (
              <option key={a} value={a}>
                {label(a)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {operationFields[action].map((f) => (
            <label className="block text-sm" key={f}>
              {label(f.replace(/([A-Z])/g, " $1").toLowerCase())}
              {f === "creatorId" ? (
                <select
                  required
                  value={values[f] ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [f]: e.target.value }))
                  }
                  className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
                >
                  <option value="">Select KOL</option>
                  {creators.map((c) => (
                    <option key={show(c.id)} value={show(c.id)}>
                      {show(c.name)}
                    </option>
                  ))}
                </select>
              ) : choices[f] ? (
                <select
                  required
                  value={values[f] ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [f]: e.target.value }))
                  }
                  className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
                >
                  <option value="">Select</option>
                  {choices[f].map((c) => (
                    <option key={c} value={c}>
                      {label(c)}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  className="mt-1"
                  value={values[f] ?? ""}
                  placeholder={
                    f === "asset"
                      ? "pUSD"
                      : f.endsWith("At")
                        ? "2026-11-05T00:00:00Z"
                        : f === "campaignId"
                          ? "Optional campaign ID"
                          : f === "rateBps"
                            ? "0–10000"
                            : undefined
                  }
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [f]: e.target.value }))
                  }
                />
              )}
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || (action !== "onboard" && !partnerId)}
        >
          {busy ? "Saving…" : "Save audited change"}
        </Button>
      </form>
    </Card>
  );
}
