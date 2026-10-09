import { describe, expect, it } from 'vitest';
import liveAssets from './__fixtures__/supported-assets.live-2026-10-09.json';
import liveQuote from './__fixtures__/quote.live-2026-10-09.json';
import liveStatus from './__fixtures__/status.live-2026-10-09.json';
import {
  BridgeApiError,
  createDepositAddresses,
  createWithdrawalAddresses,
  getBridgeStatus,
  getQuote,
  getSupportedAssets,
  parseQuote,
  parseStatus,
  type FetchLike,
} from './client';

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit }[] = []): FetchLike {
  return async (url, init) => {
    seen.push({ url, init });
    return new Response(body == null ? '' : JSON.stringify(body), { status });
  };
}

const BUILDER = '0x' + 'ab'.repeat(32);

describe('bridge client', () => {
  it('parses the live quote, keeping fees and the estimated output', () => {
    const q = parseQuote(liveQuote, 1);
    expect(q.estToTokenBaseUnit).toBe('9998226');
    expect(q.estOutputUsd).toBeCloseTo(9.997216);
    expect(q.fees.gasUsd).toBeCloseTo(0.004278);
    expect(q.fees.minReceived).toBeCloseTo(9.797272);
    expect(q.fees.appFeeLabel).toBe('Instant liquidity cost');
  });

  it('parses the live status page and keeps unknown statuses visible', () => {
    const s = parseStatus(liveStatus);
    expect(s.transactions).toHaveLength(3);
    expect(s.transactions[0].status).toBe('COMPLETED');
    expect(s.nextCursor).toMatch(/^eyJ/);
    expect(parseStatus({ transactions: [{ status: 'ON_HOLD' }], nextCursor: null }).transactions[0].status).toBe('UNKNOWN');
  });

  it('GET /supported-assets with fresh revalidation', async () => {
    const seen: { url?: string }[] = [];
    const list = await getSupportedAssets({ fresh: true, fetcher: fakeFetch(200, liveAssets, seen) });
    expect(seen[0].url).toBe('https://bridge.polymarket.com/supported-assets');
    expect(list.length).toBeGreaterThan(10);
  });

  it('POST /deposit sends the Polymarket wallet and the builder code header', async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    await createDepositAddresses('0x56687bf447db6ffa42ffe2204a05edaa20f55839', {
      builderCode: BUILDER,
      fetcher: fakeFetch(201, { address: { evm: '0x23566f8b2E82aDfCf01846E54899d110e97AC053' } }, seen),
    });
    expect(seen[0].init?.method).toBe('POST');
    expect(JSON.parse(String(seen[0].init?.body))).toEqual({ address: '0x56687bf447db6ffa42ffe2204a05edaa20f55839' });
    expect((seen[0].init?.headers as Record<string, string>)['X-Builder-Code']).toBe(BUILDER);
  });

  it('POST /withdraw uses the documented field names', async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    await createWithdrawalAddresses(
      { polymarketWallet: '0x9156dd10bea4c8d7e2d591b633d1694b1d764756', toChainId: '1', toTokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', recipient: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' },
      { fetcher: fakeFetch(201, { address: { evm: '0x23566f8b2E82aDfCf01846E54899d110e97AC053' } }, seen) },
    );
    expect(JSON.parse(String(seen[0].init?.body))).toEqual({
      address: '0x9156dd10bea4c8d7e2d591b633d1694b1d764756', toChainId: '1',
      toTokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', recipientAddr: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    });
  });

  it('maps HTTP and network failures to typed errors', async () => {
    await expect(getQuote({ fromAmountBaseUnit: '1', fromChainId: '137', fromTokenAddress: 'x', recipientAddress: 'y', toChainId: '1', toTokenAddress: 'z' }, { fetcher: fakeFetch(500, { error: 'cannot get quote' }) }))
      .rejects.toMatchObject({ kind: 'server', message: 'Bridge: cannot get quote' });
    await expect(getBridgeStatus('bad', { fetcher: fakeFetch(400, { error: 'invalid address' }) }))
      .rejects.toMatchObject({ kind: 'bad_request' });
    await expect(getSupportedAssets({ fresh: true, fetcher: async () => { throw new TypeError('fetch failed'); } }))
      .rejects.toBeInstanceOf(BridgeApiError);
    await expect(createDepositAddresses('0x56687bf447db6ffa42ffe2204a05edaa20f55839', { fetcher: fakeFetch(201, { address: { evm: 'nope' } }) }))
      .rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it('URL-encodes the bridge address and caps the page size', async () => {
    const seen: { url?: string }[] = [];
    await getBridgeStatus('CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb', { limit: 500, fetcher: fakeFetch(200, liveStatus, seen) });
    expect(seen[0].url).toBe('https://bridge.polymarket.com/status/CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb?limit=100');
  });
});
