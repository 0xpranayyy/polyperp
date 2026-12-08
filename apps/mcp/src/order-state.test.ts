import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PlaceOrderRequest } from '@polyperp/shared';
import { OrderStateStore, UNRESOLVED_BLOCK_MS } from './order-state.js';
import { ToolError } from './errors.js';

const order: PlaceOrderRequest = {
  marketId: 'btc-usd',
  side: 'buy',
  type: 'limit',
  price: 50_000,
  size: 0.01,
  leverage: 2,
  marginMode: 'isolated',
  timeInForce: 'GTC',
};

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'perpsx-mcp-orders-'));
  path = join(dir, 'orders.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function refusal(run: () => unknown): ToolError {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('client order id and the duplicate guard', () => {
  it('mints a 32-char lowercase hex client order id', () => {
    const record = new OrderStateStore(path).reserve(order);
    expect(record.clientOrderId).toMatch(/^[0-9a-f]{32}$/);
    expect(record.status).toBe('reserved');
  });

  it('refuses an identical order while the first is unresolved, rather than sending it twice', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.markSubmitted(first.fingerprint);
    const error = refusal(() => store.reserve(order));
    expect(error.code).toBe('duplicate_order');
    expect(error.message).toContain(first.clientOrderId);
    expect(error.message).toContain('was not sent again');
  });

  it('refuses while the first is only reserved, not yet sent', () => {
    const store = new OrderStateStore(path);
    store.reserve(order);
    expect(refusal(() => store.reserve(order)).code).toBe('duplicate_order');
  });

  it('tells the agent not to place anything when the earlier outcome is unknown', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.markIndeterminate(first.fingerprint, 'websocket ack unreadable');
    const error = refusal(() => store.reserve(order));
    expect(error.message).toContain('outcome is unknown');
    expect(error.data).toMatchObject({ status: 'indeterminate' });
  });

  it('treats a different size, side or price as a different order', () => {
    const store = new OrderStateStore(path);
    store.markSubmitted(store.reserve(order).fingerprint);
    expect(() => store.reserve({ ...order, size: 0.02 })).not.toThrow();
    expect(() => store.reserve({ ...order, side: 'sell' })).not.toThrow();
    expect(() => store.reserve({ ...order, price: 50_001 })).not.toThrow();
    expect(() => store.reserve({ ...order, leverage: 3 })).not.toThrow();
    expect(() => store.reserve({ ...order, reduceOnly: true })).not.toThrow();
  });

  it('allows an identical order again once the first resolved', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.markResolved(first.fingerprint, '1234', 'filled');
    const second = store.reserve(order);
    expect(second.clientOrderId).not.toBe(first.clientOrderId);
  });

  it('stops blocking once the unresolved record is older than the window', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.markSubmitted(first.fingerprint);
    const later = Date.now() + UNRESOLVED_BLOCK_MS + 1;
    expect(() => store.reserve(order, later)).not.toThrow();
  });

  it('frees the fingerprint when nothing was signed', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.release(first.fingerprint);
    expect(() => store.reserve(order)).not.toThrow();
  });

  it('will not release a record that was already sent', () => {
    const store = new OrderStateStore(path);
    const first = store.reserve(order);
    store.markSubmitted(first.fingerprint);
    store.release(first.fingerprint);
    expect(refusal(() => store.reserve(order)).code).toBe('duplicate_order');
  });
});

describe('recovery after a crash or restart', () => {
  it('persists a reservation before anything is signed', () => {
    const record = new OrderStateStore(path).reserve(order);
    const onDisk = JSON.parse(readFileSync(path, 'utf8')) as { version: number; records: Array<{ clientOrderId: string }> };
    expect(onDisk.version).toBe(1);
    expect(onDisk.records[0].clientOrderId).toBe(record.clientOrderId);
  });

  it('still refuses the duplicate after a restart', () => {
    const before = new OrderStateStore(path);
    const first = before.reserve(order);
    before.markSubmitted(first.fingerprint);

    const after = new OrderStateStore(path);
    const error = refusal(() => after.reserve(order));
    expect(error.code).toBe('duplicate_order');
    expect(error.message).toContain(first.clientOrderId);
  });

  it('surfaces in-flight ids after a restart so they can be reconciled', () => {
    const before = new OrderStateStore(path);
    const submitted = before.reserve(order);
    before.markSubmitted(submitted.fingerprint);
    const unknown = before.reserve({ ...order, size: 0.02 });
    before.markIndeterminate(unknown.fingerprint, 'ack unreadable');
    const done = before.reserve({ ...order, size: 0.03 });
    before.markResolved(done.fingerprint, '99', 'filled');

    const unresolved = new OrderStateStore(path).unresolved();
    expect(unresolved.map((record) => record.status).sort()).toEqual(['indeterminate', 'submitted']);
    expect(unresolved.map((record) => record.clientOrderId)).toContain(submitted.clientOrderId);
  });

  it('starts clean rather than refusing to run when the state file is corrupt', () => {
    writeFileSync(path, '{not json');
    const store = new OrderStateStore(path);
    expect(store.all()).toEqual([]);
    expect(() => store.reserve(order)).not.toThrow();
  });

  it('writes the file 0600', () => {
    new OrderStateStore(path).reserve(order);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});
