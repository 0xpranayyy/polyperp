import { fromBaseUnits, PUSD_DECIMALS, type BridgeAsset } from './assets';
import type { BridgeQuote } from './client';
import { MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';

const scale = BigInt(10) ** BigInt(PUSD_DECIMALS);
const required = BigInt(MIN_DEPOSIT_PUSD) * scale;
const ceil = (a: bigint, b: bigint) => (a + b - BigInt(1)) / b;

// Use the provider's minimum net output when available. The estimate already
// includes routing costs, so subtracting fees again would overstate the floor.
export function depositPolicy(asset: BridgeAsset, input: bigint, quote: BridgeQuote) {
  const usd = quote.estInputUsd;
  const net = quote.estToTokenBaseUnit;
  if (!net || !usd || !Number.isFinite(usd) || usd <= 0 || input <= BigInt(0)) return null;
  const estimated = BigInt(net);
  const min = quote.fees.minReceived;
  const floor = min == null ? estimated : BigInt(Math.floor(min * Number(scale)));
  const conservative = floor < estimated ? floor : estimated;
  const inputUsd = BigInt(Math.floor(usd * 1e6));
  if (inputUsd <= BigInt(0) || conservative <= BigInt(0)) return null;
  const bridge = ceil(input * BigInt(Math.ceil(asset.minUsd * 1e6)), inputUsd);
  const perps = ceil(input * required, conservative);
  return {
    sufficient: usd >= asset.minUsd && conservative >= required,
    minimum: fromBaseUnits(bridge > perps ? bridge : perps, asset.decimals),
    net: fromBaseUnits(conservative, PUSD_DECIMALS),
  };
}
