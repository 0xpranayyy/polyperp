#!/usr/bin/env node
/** Smoke test Polymarket Perps mainnet public API via SDK */
import { createRequire } from 'node:module';

const webRequire = createRequire(new URL('../apps/web/package.json', import.meta.url));
const { createPublicClient } = webRequire('@polymarket/client');

const client = createPublicClient();
const [instruments, tickers] = await Promise.all([
  client.fetchPerpsInstruments(),
  client.fetchPerpsTickers(),
]);

console.log(`✓ ${instruments.length} instruments`);
const btc = instruments.find((i) => i.symbol === 'BTC-USD');
if (!btc) throw new Error('BTC-USD not found');
const ticker = tickers.find((t) => t.instrumentId === btc.id);
console.log(`✓ BTC-USD id=${btc.id} mark=${ticker?.markPrice}`);

const book = await client.fetchPerpsBook({ instrumentId: btc.id, depth: 10 });
console.log(`✓ order book bids=${book.bids?.length ?? 0} asks=${book.asks?.length ?? 0}`);
console.log('Mainnet smoke test passed');
