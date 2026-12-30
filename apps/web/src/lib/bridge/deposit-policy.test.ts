import { it, expect } from 'vitest';
import { parseQuote } from './client';
import { parseSupportedAssets } from './assets';
import { depositPolicy } from './deposit-policy';
import assets from './__fixtures__/supported-assets.live-2026-10-09.json';
import fixture from './__fixtures__/quote.live-2026-10-09.json';

const asset = { ...parseSupportedAssets(assets)[0], decimals: 6, minUsd: 2 };
const quote = parseQuote(fixture);
it('rounds upward for net output and bridge minimum independently', () => {
  const q = {
    ...quote,
    estInputUsd: 10,
    estToTokenBaseUnit: '10000000',
    fees: { ...quote.fees, minReceived: 9.9 },
  };
  expect(depositPolicy(asset, BigInt(10000000), q)).toMatchObject({ minimum: '10.101011', sufficient: false });
  expect(depositPolicy({ ...asset, minUsd: 15 }, BigInt(10000000), q)?.minimum).toBe('15');
  expect(depositPolicy(asset, BigInt(10000000), { ...q, fees: { ...q.fees, minReceived: 10 } })?.sufficient).toBe(
    true,
  );
});
it('blocks incomplete estimates and the historical sub-minimum route', () => {
  expect(depositPolicy(asset, BigInt(10000000), quote)?.sufficient).toBe(false);
  expect(depositPolicy(asset, BigInt(10000000), { ...quote, estInputUsd: null })).toBeNull();
  expect(depositPolicy(asset, BigInt(10000000), { ...quote, estToTokenBaseUnit: null })).toBeNull();
});
