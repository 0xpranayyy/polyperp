/**
 * Smoke check: start the real server over stdio and call its read tools
 * against the live venue.
 *
 *   node scripts/smoke.mjs
 *
 * It places nothing and cancels nothing. Market-data tools are checked always;
 * the account tools are checked only when this machine is authorised, and are
 * reported as skipped otherwise. Any output on the server's stdout other than
 * JSON-RPC would break the transport, so this doubles as a check that nothing
 * logs to stdout.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// Launch it exactly the way an agent client would: the built entry point.
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'dist/index.mjs')],
  cwd: root,
  stderr: 'pipe',
});

const client = new Client({ name: 'perpsx-smoke', version: '0.1.0' });

let failures = 0;
const log = (...parts) => console.log(...parts);

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { isError: Boolean(result.isError), parsed };
}

async function expectOk(name, args, describe) {
  const { isError, parsed } = await call(name, args);
  if (isError) {
    failures += 1;
    log(`  FAIL ${name}: ${parsed.error} — ${String(parsed.message).slice(0, 180)}`);
    return null;
  }
  log(`  ok   ${name}: ${describe(parsed)}`);
  return parsed;
}

async function expectAccount(name, args, describe) {
  const { isError, parsed } = await call(name, args);
  if (isError) {
    if (parsed.error === 'not_authorized' || parsed.error === 'session_expired') {
      log(`  skip ${name}: ${parsed.error} (no live session on this machine)`);
      return null;
    }
    failures += 1;
    log(`  FAIL ${name}: ${parsed.error} — ${String(parsed.message).slice(0, 180)}`);
    return null;
  }
  log(`  ok   ${name}: ${describe(parsed)}`);
  return parsed;
}

try {
  await client.connect(transport);
  transport.stderr?.on('data', (chunk) => process.stderr.write(chunk));

  const tools = (await client.listTools()).tools;
  log(`\ntools (${tools.length}): ${tools.map((tool) => tool.name).join(', ')}\n`);

  log('market data (public, no account needed)');
  const markets = await expectOk('list_markets', { limit: 5 }, (value) => `${value.count} markets, first ${value.markets[0]?.symbol} @ ${value.markets[0]?.markPrice}`);
  const symbol = markets?.markets?.[0]?.symbol ?? 'BTC-USD';
  await expectOk('get_market', { market: symbol }, (value) => `${value.market.symbol} mark ${value.market.markPrice}, maxLeverage ${value.market.maxLeverage}x, minNotional ${value.market.minNotional}`);
  await expectOk('get_order_book', { market: symbol, depth: 10 }, (value) => `bid ${value.bestBid} / ask ${value.bestAsk}, ${value.bids.length}x${value.asks.length} levels`);
  await expectOk('get_candles', { market: symbol, interval: '1h', limit: 5 }, (value) => `${value.count} candles, last close ${value.candles.at(-1)?.close}`);
  await expectOk('get_funding_history', { scope: 'market', market: symbol, sinceHours: 24, limit: 5 }, (value) => `${value.count} funding points, last rate ${value.rates.at(-1)?.rate}`);

  log('\nserver state');
  await expectOk(
    'session_status',
    {},
    (value) =>
      `canTrade ${value.canTrade}, session ${
        value.session.authorized ? (value.session.expired ? 'EXPIRED' : `valid until ${value.session.expiresAt}`) : 'not authorised'
      }, halted ${value.halt.halted}, limits ${value.limits ? 'loaded' : `missing (${String(value.limitsError).slice(0, 60)}…)`}`,
  );

  log('\naccount (needs an authorised session)');
  await expectAccount('get_balance', {}, (value) => `equity ${value.balance.balancePusd}, available ${value.balance.availableBalance}`);
  await expectAccount('get_positions', {}, (value) => `${value.count} positions, open notional ${value.openNotionalUsd}`);
  await expectAccount('get_open_orders', {}, (value) => `${value.count} resting orders`);
  await expectAccount('get_fills', { limit: 5 }, (value) => `${value.count} recent fills`);
  await expectAccount('get_funding_history', { scope: 'account', sinceHours: 168, limit: 5 }, (value) => `${value.count} payments, net ${value.netUsd}`);

  log(`\n${failures === 0 ? 'SMOKE OK' : `SMOKE FAILED (${failures})`}`);
} finally {
  await client.close().catch(() => {});
}

process.exit(failures === 0 ? 0 : 1);
