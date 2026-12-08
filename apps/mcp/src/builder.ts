/**
 * PerpsX builder attribution, agent side.
 *
 * `apps/web` refuses to open new exposure unless the order is attributed to the
 * PerpsX builder and the trader has approved the fee — see
 * `assertOrderSubmissionAllowed` in `apps/web/src/lib/api.ts`, which is driven
 * by `builderFeeOrderGate` in `apps/web/src/lib/polymarket/builder-fee.ts`.
 * That policy is mandatory in production, so an agent without the same gate
 * would place untagged orders against a rule the web app enforces on every
 * human trader. This module is that gate for the MCP server.
 *
 * Why the policy is copied instead of imported: the web original lives in a
 * `'use client'` module whose top-level `create()` builds a zustand store, so
 * importing it would pull zustand and React into this server's runtime for the
 * sake of four pure functions. `src/builder.test.ts` imports the web originals
 * and asserts this copy agrees with them across the whole truth table, so the
 * two cannot drift silently. Any change to the web gate fails those tests.
 *
 * Where the settings come from: the PerpsX server, never this machine's
 * environment. `/api/builder/status` has already applied the environment
 * parse, the operator pause flag and Polymarket's builder-registration check
 * (`apps/web/src/lib/server/builder-fee.ts`). Reading it keeps one source of
 * truth and honours the operator kill switch. Its address and rate are public
 * — they are shown to a trader before they approve — so nothing secret is
 * fetched or logged here.
 *
 * Fail-closed, deliberately: a status that cannot be read blocks every order,
 * as it does in the browser. Reduce-only orders need the builder tag but do
 * not need a separate fee-approval grant.
 */
import { parsePerpsFee, type PerpsBuilderFeeSettings } from '@/lib/polymarket/builder-auth';

export type { PerpsBuilderFeeSettings };

/** The venue's approval record, narrowed to the fields the policy reads. */
export interface BuilderApprovalLike {
  builder: string;
  maxFeeRate: string;
  approvalVersion?: number;
  sequence?: number;
}

/**
 * The rate in the trader's latest grant to `builder`; 0 when none or revoked.
 *
 * Mirrors `approvedRate` in apps/web/src/lib/polymarket/builder-fee.ts.
 */
export function approvedRate(approvals: readonly BuilderApprovalLike[], builder: string): number {
  const mine = approvals.filter((a) => a.builder.toLowerCase() === builder.toLowerCase());
  if (mine.length === 0) return 0;
  const latest = mine.reduce((a, b) => ((b.approvalVersion ?? 0) > (a.approvalVersion ?? 0)
    || ((b.approvalVersion ?? 0) === (a.approvalVersion ?? 0) && (b.sequence ?? 0) > (a.sequence ?? 0)) ? b : a));
  const rate = Number(latest.maxFeeRate);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/**
 * Whether the saved positive maximum fee grant covers the current builder fee.
 *
 * Mirrors `approvalCovers` in apps/web/src/lib/polymarket/builder-fee.ts.
 */
export function approvalCovers(
  approvals: readonly BuilderApprovalLike[],
  builder: string,
  feeRate: string,
): boolean {
  const intended = Number(feeRate);
  const maximum = approvedRate(approvals, builder);
  return Number.isFinite(intended) && intended > 0 && maximum >= intended;
}

/** The fee actually charged on a new fill: the lower of the builder rate and the trader's cap. */
export function effectiveBuilderFeeRate(
  settings: PerpsBuilderFeeSettings | null,
  approved: boolean | null,
  maximum: number | null,
): number {
  if (!settings || approved !== true || maximum == null) return 0;
  const configured = Number(settings.feeRate);
  if (!Number.isFinite(configured) || configured <= 0 || !Number.isFinite(maximum) || maximum <= 0) return 0;
  return Math.min(configured, maximum);
}

export type BuilderFeeOrderGate =
  | 'allow'
  | 'attribution-unavailable'
  | 'approval-required'
  | 'approval-status-unavailable';

export interface BuilderGateState {
  settings: PerpsBuilderFeeSettings | null;
  required?: boolean;
  approved: boolean | null;
  selfBuilderAccount?: boolean;
  sessionTaggedBuilder?: string | null;
}

/**
 * Whether an order may be submitted.
 *
 * Mirrors `builderFeeOrderGate` in apps/web/src/lib/polymarket/builder-fee.ts
 * exactly, including the order of the checks and the fail-closed default when
 * `required` is absent.
 */
export function builderFeeOrderGate(state: BuilderGateState, reduceOnly: boolean): BuilderFeeOrderGate {
  if (state.selfBuilderAccount) return 'attribution-unavailable';
  if (!state.settings) return 'attribution-unavailable';
  // The SDK resolves builder terms only after the trader has a positive saved
  // grant. Let new-risk requests explain the missing consent before requiring
  // those terms; this still blocks submission until the user approves.
  if (!reduceOnly && state.approved === false) return 'approval-required';
  if (!reduceOnly && state.approved == null) return 'approval-status-unavailable';
  if (state.sessionTaggedBuilder?.toLowerCase() !== state.settings.builderAddress.toLowerCase()) {
    return 'attribution-unavailable';
  }
  if (reduceOnly) return 'allow';
  if (state.approved === true) return 'allow';
  return state.approved === false ? 'approval-required' : 'approval-status-unavailable';
}

/** "0.0003" → "0.03%". */
export function formatFeeRate(rate: string | number): string {
  const pct = Number(rate) * 100;
  return `${pct.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

export interface BuilderFeeStatus {
  /** Active settings, or null when the fee is off or its status is unreadable. */
  settings: PerpsBuilderFeeSettings | null;
  /** Mandatory-attribution policy. Survives an unreadable status. */
  required: boolean;
  /** The server's own reason the fee is off, when it gave one. Diagnostics only. */
  reason: string | null;
}

/**
 * No settings and a mandatory policy: new exposure is refused until the status
 * can be read again. This is the same choice `fetchBuilderStatus` makes in the
 * browser, for the same reason — an unavailable status must never silently
 * untag an order.
 */
export const FAIL_CLOSED: BuilderFeeStatus = { settings: null, required: true, reason: 'status_unavailable' };

export const DEFAULT_BUILDER_STATUS_URL = 'https://www.perpsxdex.xyz/api/builder/status';

const STATUS_CACHE_MS = 30_000;
const STATUS_TIMEOUT_MS = 5_000;

/**
 * Reads `/api/builder/status`, with the browser's caching and timeouts.
 *
 * A failure is cached for the same short window as a success, so an outage
 * costs one request per 30s rather than one per tool call.
 */
export class BuilderFeeSource {
  private cache: { at: number; value: BuilderFeeStatus } | null = null;
  private inflight: Promise<BuilderFeeStatus> | null = null;

  constructor(
    private readonly url: string = DEFAULT_BUILDER_STATUS_URL,
    private readonly clock: () => number = Date.now,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  statusUrl(): string {
    return this.url;
  }

  async read(opts: { force?: boolean } = {}): Promise<BuilderFeeStatus> {
    const now = this.clock();
    if (!opts.force && this.cache && now - this.cache.at < STATUS_CACHE_MS) return this.cache.value;
    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      let value = FAIL_CLOSED;
      try {
        const res = await this.fetchImpl(this.url, {
          cache: 'no-store',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        if (res.ok) {
          const body = (await res.json()) as Record<string, unknown>;
          value = {
            // parsePerpsFee is the web app's own validator: a malformed address
            // or an out-of-range rate leaves the fee off rather than trusted.
            settings: parsePerpsFee(body.perpsFee),
            // PerpsX requires attribution regardless of legacy optional-mode
            // flags returned by a previously deployed server.
            required: true,
            reason: typeof body.perpsFeeStatus === 'string' ? body.perpsFeeStatus : null,
          };
        }
      } catch {
        value = FAIL_CLOSED;
      } finally {
        this.inflight = null;
      }
      this.cache = { at: this.clock(), value };
      return value;
    })();

    return this.inflight;
  }

  /** Test hook. */
  reset(): void {
    this.cache = null;
  }
}

/** What the session actually achieved, alongside the policy in force. */
export interface BuilderSessionState extends BuilderFeeStatus {
  /** Trading as the builder account itself; Polymarket does not allow self-attribution. */
  selfBuilderAccount: boolean;
  /** Builder address attached to the open session, lowercased; null when untagged. */
  sessionTaggedBuilder: string | null;
  /** Whether the trader's grant covers the current rate. null = unknown or unread. */
  approved: boolean | null;
  /** The trader's approved ceiling; 0 when none or revoked, null when unknown. */
  approvedRate: number | null;
}

export const UNTAGGED: BuilderSessionState = {
  ...FAIL_CLOSED,
  selfBuilderAccount: false,
  sessionTaggedBuilder: null,
  approved: null,
  approvedRate: null,
};

/**
 * Whether a session-open failure is the venue refusing the builder selector,
 * as opposed to anything else. Mirrors the test in `openTaggedSession`: a
 * rejection that mentions signing is the trader declining, not a builder
 * problem, and must propagate.
 */
export function isBuilderSelectorRejection(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (!/builder/i.test(message)) return false;
  return !/sign|reject|denied|cancel/i.test(message);
}
