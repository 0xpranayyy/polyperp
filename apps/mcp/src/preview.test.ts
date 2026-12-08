import { describe, expect, it } from 'vitest';
import { PreviewStore } from './preview.js';
import { ToolError } from './errors.js';

type Payload = { size: number };

function storeWithClock() {
  let now = 1_000_000;
  const store = new PreviewStore<Payload>(() => now);
  return { store, advance: (ms: number) => { now += ms; }, at: () => now };
}

function code(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error.code;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('preview/confirm token lifecycle', () => {
  it('issues an opaque, prefixed token with an expiry', () => {
    const { store, at } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    expect(record.token).toMatch(/^pv_[0-9a-f]{48}$/);
    expect(record.expiresAt).toBe(at() + 20_000);
    expect(store.size()).toBe(1);
  });

  it('issues a distinct token every time', () => {
    const { store } = storeWithClock();
    const a = store.create({ fingerprint: 'fp', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    const b = store.create({ fingerprint: 'fp', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    expect(a.token).not.toBe(b.token);
  });

  it('confirms once with the matching fingerprint', () => {
    const { store } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 7 }, ttlMs: 20_000 });
    expect(store.consume(record.token, 'fp1').payload.size).toBe(7);
  });

  it('is single-use: a second confirm with the same token is refused', () => {
    const { store } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    store.consume(record.token, 'fp1');
    expect(code(() => store.consume(record.token, 'fp1'))).toBe('preview_required');
    expect(store.size()).toBe(0);
  });

  it('refuses a token that was never issued', () => {
    const { store } = storeWithClock();
    expect(code(() => store.consume('pv_deadbeef', 'fp1'))).toBe('preview_required');
  });

  it('refuses an expired token and says the market may have moved', () => {
    const { store, advance } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    advance(20_001);
    try {
      store.consume(record.token, 'fp1');
      throw new Error('expected a refusal');
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      expect((error as ToolError).code).toBe('preview_expired');
      expect((error as ToolError).message).toMatch(/market may have moved/);
    }
  });

  it('confirms right up to the expiry instant', () => {
    const { store, advance } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    advance(19_999);
    expect(() => store.consume(record.token, 'fp1')).not.toThrow();
  });

  it('burns an expired token so it cannot be retried', () => {
    const { store, advance } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    advance(30_000);
    expect(code(() => store.consume(record.token, 'fp1'))).toBe('preview_expired');
    expect(code(() => store.consume(record.token, 'fp1'))).toBe('preview_required');
  });

  it('refuses a token issued for a different order', () => {
    const { store } = storeWithClock();
    const record = store.create({ fingerprint: 'btc-buy-1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    expect(code(() => store.consume(record.token, 'btc-buy-100'))).toBe('preview_mismatch');
  });

  it('burns a mismatched token too, so it cannot be reused against its own order', () => {
    const { store } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    expect(code(() => store.consume(record.token, 'other'))).toBe('preview_mismatch');
    expect(code(() => store.consume(record.token, 'fp1'))).toBe('preview_required');
  });

  it('keeps previews only in memory, so a fresh store confirms nothing', () => {
    const { store } = storeWithClock();
    const record = store.create({ fingerprint: 'fp1', clientOrderId: '', payload: { size: 1 }, ttlMs: 20_000 });
    const afterRestart = new PreviewStore<Payload>();
    expect(code(() => afterRestart.consume(record.token, 'fp1'))).toBe('preview_required');
  });

  it('sweeps long-dead previews instead of growing without bound', () => {
    const { store, advance } = storeWithClock();
    for (let i = 0; i < 5; i += 1) {
      store.create({ fingerprint: `fp${i}`, clientOrderId: '', payload: { size: i }, ttlMs: 5_000 });
    }
    expect(store.size()).toBe(5);
    advance(5_000 + 60_001);
    store.create({ fingerprint: 'fresh', clientOrderId: '', payload: { size: 9 }, ttlMs: 5_000 });
    expect(store.size()).toBe(1);
  });
});

describe('peek, for confirming with a token alone', () => {
  const payload: Payload = { size: 3 };

  it('returns the record without spending it', () => {
    const { store } = storeWithClock();
    const created = store.create({ fingerprint: 'fp', clientOrderId: 'c', payload, ttlMs: 10_000 });
    expect(store.peek(created.token).payload).toBe(payload);
    // Still redeemable: peeking is a read, not the single use.
    expect(store.peek(created.token).payload).toBe(payload);
    expect(store.consume(created.token, 'fp').payload).toBe(payload);
  });

  it('does not let a peeked token be redeemed twice', () => {
    const { store } = storeWithClock();
    const created = store.create({ fingerprint: 'fp', clientOrderId: 'c', payload, ttlMs: 10_000 });
    store.peek(created.token);
    store.consume(created.token, 'fp');
    expect(code(() => store.consume(created.token, 'fp'))).toBe('preview_required');
  });

  it('refuses an unknown token', () => {
    const { store } = storeWithClock();
    expect(code(() => store.peek('pv_nope'))).toBe('preview_required');
  });

  it('burns an expired record so it cannot be peeked again', () => {
    const { store, advance } = storeWithClock();
    const created = store.create({ fingerprint: 'fp', clientOrderId: 'c', payload, ttlMs: 5_000 });
    advance(6_000);
    expect(code(() => store.peek(created.token))).toBe('preview_expired');
    // Gone, not merely rejected — so a re-preview cannot be mistaken for a retry.
    expect(code(() => store.peek(created.token))).toBe('preview_required');
  });

  it('leaves a fingerprint mismatch to consume, so peek can recover the order first', () => {
    const { store } = storeWithClock();
    const created = store.create({ fingerprint: 'fp', clientOrderId: 'c', payload, ttlMs: 10_000 });
    expect(store.peek(created.token).fingerprint).toBe('fp');
    expect(code(() => store.consume(created.token, 'other'))).toBe('preview_mismatch');
  });
});
