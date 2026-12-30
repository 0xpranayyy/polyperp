'use client';

import { create } from 'zustand';
import type { PerpsSession } from '@polymarket/client';
import { fetchBuilderStatus, type PerpsBuilderFeeSettings } from '@/lib/polymarket/builder-auth';

/**
 * The PerpsX builder fee, browser side. The server decides whether it is on
 * (lib/server/builder-fee.ts); here we tag trading sessions with the builder
 * address, ask for the trader's one-time approval, and let them revoke it.
 *
 * Every order requires an active PerpsX builder configuration, current fee
 * consent, and a confirmed builder-tagged session. The SDK only resolves a
 * positive builder tag from positive saved fee approval, including on
 * reduce-only orders.
 */

export interface BuilderApprovalLike {
  builder: string;
  maxFeeRate: string;
  approvalVersion?: number;
  sequence?: number;
}

// Perps SDK 0.17 resolves builderAttribution during connect(), not when the
// session object is created. Share that connection attempt between attribution
// verification and the event listener so we neither inspect too early nor
// open a duplicate WebSocket.
const sessionConnections = new WeakMap<PerpsSession, Promise<void>>();

export function connectPerpsSessionOnce(session: PerpsSession): Promise<void> {
  const existing = sessionConnections.get(session);
  if (existing) return existing;

  const connecting = session.connect().catch((error: unknown) => {
    sessionConnections.delete(session);
    throw error;
  });
  sessionConnections.set(session, connecting);
  return connecting;
}

/** The rate in the trader's latest grant to `builder`; 0 when none or revoked. */
export function approvedRate(approvals: readonly BuilderApprovalLike[], builder: string): number {
  const mine = approvals.filter((a) => a.builder.toLowerCase() === builder.toLowerCase());
  if (mine.length === 0) return 0;
  const latest = mine.reduce((a, b) => ((b.approvalVersion ?? 0) > (a.approvalVersion ?? 0)
    || ((b.approvalVersion ?? 0) === (a.approvalVersion ?? 0) && (b.sequence ?? 0) > (a.sequence ?? 0)) ? b : a));
  const rate = Number(latest.maxFeeRate);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/** Whether the saved positive maximum fee grant covers the current Builder fee. */
export function approvalCovers(approvals: readonly BuilderApprovalLike[], builder: string, feeRate: string): boolean {
  const intended = Number(feeRate);
  const maximum = approvedRate(approvals, builder);
  return Number.isFinite(intended) && intended > 0 && maximum >= intended;
}

/** Current fee on a new fill: the lower of the Builder rate and user's consent cap. */
export function effectiveBuilderFeeRate(settings: PerpsBuilderFeeSettings | null, approved: boolean | null, maximum: number | null): number {
  if (!settings || approved !== true || maximum == null) return 0;
  const configured = Number(settings.feeRate);
  if (!Number.isFinite(configured) || configured <= 0 || !Number.isFinite(maximum) || maximum <= 0) return 0;
  return Math.min(configured, maximum);
}

/** The SDK resolves the venue cap against consent, which can exceed our displayed fee. */
export function matchesConfiguredAttribution(
  attribution: PerpsSession['builderAttribution'],
  settings: PerpsBuilderFeeSettings,
): boolean {
  return attribution?.builderAddress.toLowerCase() === settings.builderAddress.toLowerCase()
    && Number(attribution.feeRate) === Number(settings.feeRate)
    && Number(settings.feeRate) > 0;
}

/** "0.0003" → "0.03%". */
export function formatFeeRate(rate: string | number): string {
  const pct = Number(rate) * 100;
  return `${pct.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

/** Whether an order must wait for confirmed builder attribution and consent. */
export type BuilderFeeOrderGate = 'allow' | 'attribution-unavailable' | 'approval-required' | 'approval-status-unavailable';

export function builderFeeOrderGate(state: {
  settings: PerpsBuilderFeeSettings | null; required?: boolean; approved: boolean | null;
  selfBuilderAccount?: boolean; sessionTaggedBuilder?: string | null;
}, reduceOnly: boolean): BuilderFeeOrderGate {
  // The registered builder account cannot attribute trades to itself.
  if (state.selfBuilderAccount) return 'attribution-unavailable';
  if (!state.settings) return 'attribution-unavailable';
  // A reduce-only order can still close exposure after fee consent has been
  // revoked or cannot be read, but it must use a session with verified builder
  // attribution. New exposure requires a positive fee grant.
  if (reduceOnly) {
    if (state.approved === false && !state.sessionTaggedBuilder) return 'approval-required';
    return state.sessionTaggedBuilder?.toLowerCase() === state.settings.builderAddress.toLowerCase()
      ? 'allow'
      : 'attribution-unavailable';
  }
  // The SDK resolves a positive builder tag only from a positive saved fee
  // approval. The UI can collect consent, but never submits new exposure while
  // approval is missing or unknown.
  if (state.approved === false) return 'approval-required';
  if (state.approved == null) return 'approval-status-unavailable';
  if (state.sessionTaggedBuilder?.toLowerCase() !== state.settings.builderAddress.toLowerCase()) return 'attribution-unavailable';
  // Every signed order must use the tagged PerpsX session.
  return 'allow';
}

export function builderFeeBlocksOrder(state: {
  settings: PerpsBuilderFeeSettings | null; required?: boolean; approved: boolean | null;
  selfBuilderAccount?: boolean; sessionTaggedBuilder?: string | null;
}, reduceOnly: boolean): boolean {
  return builderFeeOrderGate(state, reduceOnly) !== 'allow';
}

/** "Not now" is remembered per builder and rate in this browser; a new rate asks again. */
export const DISMISS_KEY_PREFIX = 'px_builder_fee_dismissed:';
const dismissKey = (s: PerpsBuilderFeeSettings) => `${DISMISS_KEY_PREFIX}${s.builderAddress.toLowerCase()}:${s.feeRate}`;
function wasDismissed(s: PerpsBuilderFeeSettings): boolean {
  try { return localStorage.getItem(dismissKey(s)) === '1'; } catch { return false; }
}

interface BuilderFeeStore {
  settings: PerpsBuilderFeeSettings | null;
  /** Mandatory policy remains active when builder status cannot be fetched. */
  required: boolean;
  /** This session is trading as the builder account; self-attribution is not supported. */
  selfBuilderAccount: boolean;
  /** Builder address attached to the currently open Perps session; null until confirmed. */
  sessionTaggedBuilder: string | null;
  /** Current configured fee is covered by the saved consent cap. null = not checked or failed. */
  approved: boolean | null;
  /** Maximum fee rate the trader approved; 0 = none or revoked. null = unknown. */
  approvedRate: number | null;
  promptOpen: boolean;
  /** "Not now": the prompt does not come back on its own (see DISMISS_KEY_PREFIX). */
  dismissed: boolean;
  busy: boolean;
  setPromptOpen: (open: boolean) => void;
  dismiss: () => void;
}

export const useBuilderFee = create<BuilderFeeStore>((set, get) => ({
  settings: null,
  required: true,
  selfBuilderAccount: false,
  sessionTaggedBuilder: null,
  approved: null,
  approvedRate: null,
  promptOpen: false,
  dismissed: false,
  busy: false,
  setPromptOpen: (promptOpen) => set({ promptOpen }),
  dismiss: () => {
    const { settings } = get();
    if (settings) { try { localStorage.setItem(dismissKey(settings), '1'); } catch { /* storage unavailable */ } }
    set({ promptOpen: false, dismissed: true });
  },
}));

async function loadSettings(force = false): Promise<PerpsBuilderFeeSettings | null> {
  const status = await fetchBuilderStatus({ force }).catch(() => null);
  const settings = status?.perpsFee ?? null;
  const required = status?.perpsFeeRequired ?? true;
  useBuilderFee.setState((s) => ({ settings, required, dismissed: s.dismissed || (!!settings && wasDismissed(settings)) }));
  return settings;
}

/** Force a fresh status read when recovering a session that started during a transient status outage. */
export function refreshBuilderFeeSettings(): Promise<PerpsBuilderFeeSettings | null> {
  return loadSettings(true);
}

/**
 * Opens a Perps session tagged with the PerpsX builder when configured.
 * A fallback untagged session may support account recovery, but the order gate
 * blocks every trade until a matching tagged session is confirmed.
 */
export async function openTaggedSession<R extends object>(
  open: (request: R | { credentials: PerpsSession['credentials'] }) => Promise<PerpsSession>,
  request: R,
  traderAddress?: string,
): Promise<PerpsSession> {
  const settings = await loadSettings();
  if (!settings) {
    useBuilderFee.setState({ selfBuilderAccount: false, sessionTaggedBuilder: null });
    return open(request);
  }
  if (traderAddress?.toLowerCase() === settings.builderAddress.toLowerCase()) {
    // Polymarket requires the builder and trader to be different accounts.
    // Keep this builder account usable for operations/testing, but never ask it
    // to approve or charge itself through the PerpsX trader flow.
    useBuilderFee.setState({
      settings: null,
      selfBuilderAccount: true,
      sessionTaggedBuilder: null,
      approved: null,
      approvedRate: null,
      promptOpen: false,
      dismissed: true,
    });
    return open(request);
  }
  useBuilderFee.setState({ selfBuilderAccount: false, sessionTaggedBuilder: null });
  let taggedSession: PerpsSession | null = null;
  try {
    taggedSession = await open({ ...request, builderAttribution: settings.builderAddress });
    // The SDK resolves the effective tag from the saved approval while
    // connecting. A requested builder selector alone is not proof of tagging.
    await connectPerpsSessionOnce(taggedSession);
    const attribution = taggedSession.builderAttribution;
    const tagged = matchesConfiguredAttribution(attribution, settings);
    useBuilderFee.setState({ sessionTaggedBuilder: tagged ? settings.builderAddress.toLowerCase() : null });
    return taggedSession;
  } catch (err) {
    if (taggedSession) await taggedSession.close().catch(() => {});
    const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
    if (!/builder/i.test(msg) || /sign|reject|denied|cancel/i.test(msg)) throw err;
    // Recovery-only session: all order paths remain blocked until a tagged
    // session is confirmed by ensureBuilderAttributedSession and the gate.
    // A failed connection can follow a successful proxy registration.
    // Resume that key instead of asking for another slot and signature.
    const session = await open(taggedSession
      ? { credentials: taggedSession.credentials }
      : request);
    useBuilderFee.setState({ sessionTaggedBuilder: null });
    return session;
  }
}

/** Re-read the trader's approval after a session opens. Errors leave it unknown. */
export async function refreshBuilderApproval(session: PerpsSession): Promise<void> {
  if (useBuilderFee.getState().selfBuilderAccount) return;
  const settings = useBuilderFee.getState().settings ?? (await loadSettings());
  if (!settings) { useBuilderFee.setState({ approved: null, approvedRate: null }); return; }
  try {
    const approvals = (await session.fetchBuilderApprovals({ builder: settings.builderAddress })) as unknown as BuilderApprovalLike[];
    const rate = approvedRate(approvals, settings.builderAddress);
    const attribution = session.builderAttribution;
    const tagged = matchesConfiguredAttribution(attribution, settings);
    // An older grant may authorize more than the fee shown here. The SDK
    // adopts the venue cap or grant, whichever is lower, for new orders.
    // Require explicit approval of the configured rate before using a
    // session whose resolved rate exceeds it.
    const excessiveTag = attribution?.builderAddress.toLowerCase() === settings.builderAddress.toLowerCase()
      && Number(attribution.feeRate) > Number(settings.feeRate);
    const approved = approvalCovers(approvals, settings.builderAddress, settings.feeRate) && !excessiveTag;
    // Approval state is checked quietly when the session opens. Do not interrupt
    // the user on refresh; the approval prompt is opened only after they choose
    // to submit an order that requires builder attribution.
    useBuilderFee.setState({ approved, approvedRate: rate, sessionTaggedBuilder: tagged ? settings.builderAddress.toLowerCase() : null, promptOpen: false });
  } catch {
    // A failed refresh cannot establish that the current session still has
    // valid terms. Clear the cached tag so reduce-only orders fail closed too.
    useBuilderFee.setState({ approved: null, approvedRate: null, sessionTaggedBuilder: null, promptOpen: false });
  }
}

/** One wallet signature; no gas. Approves exactly the PerpsX rate shown to the trader. */
export async function approveBuilderFee(session: PerpsSession): Promise<void> {
  const settings = useBuilderFee.getState().settings;
  if (!settings) throw new Error('The PerpsX fee is not active');
  useBuilderFee.setState({ busy: true });
  try {
    await session.approveBuilderFee({ builderAddress: settings.builderAddress, maxFeeRate: settings.feeRate });
    const attribution = session.builderAttribution;
    const tagged = matchesConfiguredAttribution(attribution, settings);
    useBuilderFee.setState({
      approved: true,
      approvedRate: Number(settings.feeRate),
      sessionTaggedBuilder: tagged ? settings.builderAddress.toLowerCase() : null,
      promptOpen: false,
    });
  } finally {
    useBuilderFee.setState({ busy: false });
  }
}

/** Revokes consent. New orders stop paying the fee; accepted orders keep their terms. */
export async function revokeBuilderFee(session: PerpsSession): Promise<void> {
  const settings = useBuilderFee.getState().settings;
  useBuilderFee.setState({ busy: true });
  try {
    await session.revokeBuilderFee(settings?.builderAddress);
    useBuilderFee.setState({ approved: false, approvedRate: 0, sessionTaggedBuilder: null, dismissed: true, promptOpen: false });
  } finally {
    useBuilderFee.setState({ busy: false });
  }
}
