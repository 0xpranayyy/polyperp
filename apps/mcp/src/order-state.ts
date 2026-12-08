/**
 * Durable order state: the duplicate guard, and what survives a restart.
 *
 * Two jobs:
 *
 * 1. Idempotency. Every order carries a `clientOrderId`, which Polymarket
 *    rejects as `duplicate_order` if it is reused. We go further: an identical
 *    order (same market, side, type, size, price, TIF, flags, leverage, margin
 *    mode — `orderFingerprint` from the web app) is refused outright while an
 *    earlier one with that fingerprint is still unresolved, rather than being
 *    sent again under a fresh id. An agent that retries a tool call after a
 *    timeout must not double its position.
 *
 * 2. Recovery. The record is written with fsync-safe rename semantics BEFORE
 *    the signed order goes out, so a crash between signing and acknowledgement
 *    leaves a `submitted` row on disk. On the next start the server can say
 *    which ids were in flight instead of losing them.
 */
import { readFileSync } from 'node:fs';
import type { PlaceOrderRequest } from '@polyperp/shared';
import { orderFingerprint } from '@/lib/client-order-id';
import { newClientOrderId } from '@/lib/polymarket/orders';
import { ORDER_STATE_FILE, homeFile } from './paths.js';
import { writeJsonFile } from './fs-util.js';
import { ToolError } from './errors.js';

export type OrderRecordStatus =
  /** id minted, nothing signed yet */
  | 'reserved'
  /** signed and sent; the venue may have it */
  | 'submitted'
  /** terminal: the venue told us what happened */
  | 'resolved'
  /** sent, outcome unknown — never reuse, never resend */
  | 'indeterminate';

export type OrderRecord = {
  fingerprint: string;
  clientOrderId: string;
  status: OrderRecordStatus;
  marketId: string;
  side: string;
  size: number;
  createdAt: string;
  updatedAt: string;
  /** Venue order id once known. */
  venueOrderId?: string;
  /** Venue status string, verbatim. */
  venueStatus?: string;
  note?: string;
};

type StateFile = { version: 1; records: OrderRecord[] };

/**
 * How long an unresolved record keeps blocking an identical order. Long enough
 * that a retry loop cannot slip past it, short enough that a genuinely new
 * identical order is possible later in the session.
 */
export const UNRESOLVED_BLOCK_MS = 5 * 60 * 1000;
/** Resolved records are kept this long for `session_status` and audit context. */
export const RETAIN_MS = 24 * 60 * 60 * 1000;

export class OrderStateStore {
  private records = new Map<string, OrderRecord>();

  constructor(private readonly path: string = homeFile(ORDER_STATE_FILE)) {
    this.load();
  }

  private load(): void {
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as StateFile;
      if (raw?.version !== 1 || !Array.isArray(raw.records)) return;
      for (const record of raw.records) {
        if (record?.fingerprint && record.clientOrderId) this.records.set(record.fingerprint, record);
      }
    } catch {
      // No state yet, or a file we cannot parse. Starting from empty is safe for
      // the duplicate guard (the venue still rejects a reused clientOrderId) and
      // is the only option that lets the server run at all.
    }
  }

  private persist(): void {
    const cutoff = Date.now() - RETAIN_MS;
    const records = [...this.records.values()].filter(
      (record) => record.status !== 'resolved' || Date.parse(record.updatedAt) >= cutoff,
    );
    this.records = new Map(records.map((record) => [record.fingerprint, record]));
    writeJsonFile(this.path, { version: 1, records } satisfies StateFile);
  }

  /**
   * Mint and persist a client order id for this order, or refuse because an
   * identical order is already unresolved.
   */
  reserve(order: PlaceOrderRequest, now = Date.now()): OrderRecord {
    const fingerprint = orderFingerprint(order);
    const existing = this.records.get(fingerprint);
    if (existing && existing.status !== 'resolved') {
      const ageMs = now - Date.parse(existing.updatedAt);
      if (Number.isFinite(ageMs) && ageMs < UNRESOLVED_BLOCK_MS) {
        throw new ToolError(
          'duplicate_order',
          `An identical order is already ${existing.status} under client order id ${existing.clientOrderId} `
            + `(${new Date(existing.createdAt).toISOString()}). It was not sent again. `
            + (existing.status === 'indeterminate'
              ? 'Its outcome is unknown — check open_orders and fills for that client order id before placing anything.'
              : 'Check open_orders and fills, or wait for it to resolve.'),
          { clientOrderId: existing.clientOrderId, status: existing.status },
        );
      }
    }
    const record: OrderRecord = {
      fingerprint,
      clientOrderId: newClientOrderId(),
      status: 'reserved',
      marketId: order.marketId,
      side: order.side,
      size: order.size,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
    this.records.set(fingerprint, record);
    this.persist();
    return record;
  }

  /** Called immediately before the signed order leaves this process. */
  markSubmitted(fingerprint: string): void {
    this.update(fingerprint, { status: 'submitted' });
  }

  markResolved(fingerprint: string, venueOrderId: string | undefined, venueStatus: string | undefined): void {
    this.update(fingerprint, { status: 'resolved', venueOrderId, venueStatus });
  }

  markIndeterminate(fingerprint: string, note: string): void {
    this.update(fingerprint, { status: 'indeterminate', note });
  }

  /** A refusal before anything was signed frees the fingerprint again. */
  release(fingerprint: string): void {
    const record = this.records.get(fingerprint);
    if (!record || record.status !== 'reserved') return;
    this.records.delete(fingerprint);
    this.persist();
  }

  private update(fingerprint: string, patch: Partial<OrderRecord>): void {
    const record = this.records.get(fingerprint);
    if (!record) return;
    this.records.set(fingerprint, { ...record, ...patch, updatedAt: new Date().toISOString() });
    this.persist();
  }

  get(fingerprint: string): OrderRecord | undefined {
    return this.records.get(fingerprint);
  }

  /** Everything the venue has not confirmed — what a restart needs to surface. */
  unresolved(): OrderRecord[] {
    return [...this.records.values()].filter((record) => record.status !== 'resolved');
  }

  all(): OrderRecord[] {
    return [...this.records.values()];
  }
}
