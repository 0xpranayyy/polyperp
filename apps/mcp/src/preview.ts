/**
 * The preview/confirm gate for `place_order`.
 *
 * First call: no order is signed. It returns the computed size, notional,
 * margin, leverage, estimated liquidation price and fee estimate, plus a token.
 * Second call: the same parameters plus that token actually submits.
 *
 * Tokens live in memory only and expire in seconds. Both properties are
 * deliberate — a restart must invalidate every outstanding preview, and a
 * preview priced against a market that has since moved must not be
 * confirmable. The token is also bound to the exact order parameters, so it
 * cannot be carried across to a different order.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ToolError } from './errors.js';

export type PreviewRecord<T> = {
  token: string;
  fingerprint: string;
  clientOrderId: string;
  payload: T;
  createdAt: number;
  expiresAt: number;
};

export class PreviewStore<T> {
  private previews = new Map<string, PreviewRecord<T>>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  create(args: { fingerprint: string; clientOrderId: string; payload: T; ttlMs: number }): PreviewRecord<T> {
    this.sweep();
    const createdAt = this.now();
    const record: PreviewRecord<T> = {
      token: `pv_${randomBytes(24).toString('hex')}`,
      fingerprint: args.fingerprint,
      clientOrderId: args.clientOrderId,
      payload: args.payload,
      createdAt,
      expiresAt: createdAt + args.ttlMs,
    };
    this.previews.set(record.token, record);
    return record;
  }

  /**
   * Single use: the token is removed whether or not it validates, so a leaked
   * or guessed token cannot be retried, and a confirmed order cannot be
   * submitted twice off one preview.
   */
  /**
   * Reads a record without spending it, so a confirm-by-token call can recover
   * what was previewed and re-run the limit checks before the token is spent.
   *
   * Does NOT weaken single use: submission still goes through `consume`, which
   * is the only method that deletes a live record. An expired record is deleted
   * here, because it can never be used again anyway.
   */
  peek(token: string): PreviewRecord<T> {
    this.sweep();
    const record = this.find(token);
    if (!record) {
      throw new ToolError(
        'preview_required',
        'That confirmation token is not valid here. Call place_order without a token first to get a fresh preview, then confirm with the token it returns. '
          + 'Tokens are single-use, expire within seconds, and do not survive a restart of this server.',
      );
    }
    if (record.expiresAt <= this.now()) {
      this.previews.delete(record.token);
      throw new ToolError(
        'preview_expired',
        `That preview expired at ${new Date(record.expiresAt).toISOString()} and was not submitted — the market may have moved since it was priced.`,
        { expiresAt: new Date(record.expiresAt).toISOString() },
      );
    }
    return record;
  }

  consume(token: string, fingerprint: string): PreviewRecord<T> {
    this.sweep();
    const record = this.find(token);
    if (!record) {
      throw new ToolError(
        'preview_required',
        'That confirmation token is not valid here. Call place_order without a token first to get a fresh preview, then confirm with the token it returns. '
          + 'Tokens are single-use, expire within seconds, and do not survive a restart of this server.',
      );
    }
    this.previews.delete(record.token);
    if (record.expiresAt <= this.now()) {
      throw new ToolError(
        'preview_expired',
        `That preview expired at ${new Date(record.expiresAt).toISOString()} and was not submitted — the market may have moved since it was priced. `
          + 'Call place_order again without a token for a fresh preview.',
        { expiresAt: new Date(record.expiresAt).toISOString() },
      );
    }
    if (record.fingerprint !== fingerprint) {
      throw new ToolError(
        'preview_mismatch',
        'That confirmation token was issued for a different order. Nothing was sent. '
          + 'Confirm with exactly the parameters the preview was built from, or request a new preview.',
      );
    }
    return record;
  }

  private find(token: string): PreviewRecord<T> | undefined {
    const candidate = this.previews.get(token);
    if (!candidate) return undefined;
    // Constant-time compare on the way out too: the map lookup already matched,
    // this guards against a length-equal near miss from a mutated copy.
    const a = Buffer.from(candidate.token);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b) ? candidate : undefined;
  }

  private sweep(): void {
    const now = this.now();
    for (const [token, record] of this.previews) {
      if (record.expiresAt <= now - 60_000) this.previews.delete(token);
    }
  }

  size(): number {
    return this.previews.size;
  }
}
