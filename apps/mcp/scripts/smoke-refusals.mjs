/**
 * Refusal checks: drive the built server with an isolated home directory that
 * holds tight risk limits and a deliberately EXPIRED session key, and confirm
 * every write tool refuses for the right reason.
 *
 *   node scripts/smoke-refusals.mjs
 *
 * No order is ever placed: every call here is expected to be refused, and a
 * call that is NOT refused is a failure. The expired credential is fabricated
 * locally and is not a real Polymarket session, which is exactly why this can
 * run unattended.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const home = mkdtempSync(join(tmpdir(), 'perpsx-mcp-refusals-'));

const limits = {
  maxNotionalPerOrder: 25,
  maxLeverage: 2,
  maxOpenNotional: 50,
  dailyLossLimit: 10,
  allowedMarkets: ['BTC-USD'],
  previewTtlMs: 5_000,
};
writeFileSync(join(home, 'config.json'), JSON.stringify(limits, null, 2), { mode: 0o600 });

// Shaped like a real credential file, with an expiry in the past. Not a usable key.
const expired = {
  version: 1,
  account: {
    signer: '0x1111111111111111111111111111111111111111',
    wallet: '0x2222222222222222222222222222222222222222',
    walletType: 3,
  },
  clob: { key: '11111111-2222-3333-4444-555555555555', secret: 'bm90LWEtcmVhbC1zZWNyZXQ=', passphrase: 'f'.repeat(64) },
  perps: {
    proxy: '0x3333333333333333333333333333333333333333',
    privateKey: `0x${'ab'.repeat(32)}`,
    secret: 'bm90LWEtcmVhbC1zZXNzaW9u',
    expiresAt: Date.now() - 60 * 60 * 1000,
  },
  label: 'expired fixture',
  createdAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
};
writeFileSync(join(home, 'credentials.json'), JSON.stringify(expired, null, 2), { mode: 0o600 });
chmodSync(join(home, 'credentials.json'), 0o600);

const client = new Client({ name: 'perpsx-smoke-refusals', version: '0.1.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'dist/index.mjs')],
  cwd: root,
  env: { ...process.env, PERPSX_MCP_HOME: home },
  stderr: 'pipe',
});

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

async function expectRefusal(label, name, args, expectedCode, mustMention = []) {
  const { isError, parsed } = await call(name, args);
  if (!isError) {
    failures += 1;
    log(`  FAIL ${label}: NOT refused — ${JSON.stringify(parsed).slice(0, 200)}`);
    return;
  }
  if (parsed.error !== expectedCode) {
    failures += 1;
    log(`  FAIL ${label}: refused as "${parsed.error}", expected "${expectedCode}" — ${String(parsed.message).slice(0, 160)}`);
    return;
  }
  const missing = mustMention.filter((needle) => !String(parsed.message).includes(needle));
  if (missing.length > 0) {
    failures += 1;
    log(`  FAIL ${label}: message omits ${missing.join(', ')} — ${String(parsed.message).slice(0, 200)}`);
    return;
  }
  log(`  ok   ${label}: ${parsed.error} — ${String(parsed.message).slice(0, 130)}`);
}

async function expectSuccess(label, name, args, check) {
  const { isError, parsed } = await call(name, args);
  if (isError) {
    failures += 1;
    log(`  FAIL ${label}: ${parsed.error} — ${String(parsed.message).slice(0, 160)}`);
    return null;
  }
  const problem = check?.(parsed);
  if (problem) {
    failures += 1;
    log(`  FAIL ${label}: ${problem}`);
    return null;
  }
  log(`  ok   ${label}`);
  return parsed;
}

const order = { market: 'BTC-USD', side: 'buy', type: 'limit', price: 50_000, size: 0.0002, leverage: 1 };

try {
  await client.connect(transport);
  transport.stderr?.on('data', () => {});

  log('\nrisk limits (nothing reaches the venue)');
  await expectRefusal('market outside allowedMarkets', 'place_order', { ...order, market: 'ETH-USD' }, 'market_not_allowed', ['BTC-USD']);
  await expectRefusal('leverage above maxLeverage', 'place_order', { ...order, leverage: 10 }, 'risk_limit', ['10x', '2x']);
  await expectRefusal('set_leverage above maxLeverage', 'set_leverage', { market: 'BTC-USD', leverage: 25 }, 'risk_limit', ['25', '2x']);

  log('\nexpired session');
  await expectRefusal('place_order on an expired session', 'place_order', order, 'session_expired', ['npm run authorize', 'never opens a new trading session']);
  await expectRefusal('get_balance on an expired session', 'get_balance', {}, 'session_expired', ['npm run authorize']);
  await expectRefusal('cancel_all on an expired session', 'cancel_all', {}, 'session_expired', ['npm run authorize']);

  log('\nargument handling');
  await expectRefusal('size and sizeUsd together', 'place_order', { ...order, sizeUsd: 100 }, 'validation', ['not both']);
  await expectRefusal('neither size nor sizeUsd', 'place_order', { market: 'BTC-USD', side: 'buy', type: 'market', leverage: 1 }, 'validation', ['size (base units', 'sizeUsd']);
  await expectRefusal('no market and no token', 'place_order', { side: 'buy', size: 0.001 }, 'validation', ['market and side are required']);
  await expectRefusal('a token alone that is not real', 'place_order', { confirmationToken: 'pv_not_a_real_token' }, 'preview_required', ['single-use']);
  await expectRefusal('close_position with no market and no token', 'close_position', {}, 'validation', ['market is required']);

  log('\nbuilder attribution');
  // The gate itself needs a live session to reach, so what is checked here is
  // the config surface and the fail-closed reporting. The policy logic, and its
  // agreement with the web app's own gate, are covered by src/builder.test.ts.
  writeFileSync(join(home, 'config.json'), JSON.stringify({ ...limits, builderStatusUrl: 'not-a-url' }, null, 2), { mode: 0o600 });
  await expectRefusal('a malformed builderStatusUrl is rejected', 'place_order', order, 'config_invalid', ['builderStatusUrl']);
  writeFileSync(join(home, 'config.json'), JSON.stringify({ ...limits, builderStatusUrl: 'https://127.0.0.1:1/api/builder/status' }, null, 2), { mode: 0o600 });
  await expectSuccess('an unreachable policy does not report canTrade', 'session_status', {}, (value) => (
    value.canTrade === false ? null : 'expected canTrade=false while the policy cannot be read'
  ));
  writeFileSync(join(home, 'config.json'), JSON.stringify(limits, null, 2), { mode: 0o600 });

  log('\nsession_status still answers');
  await expectSuccess('session_status reports the expiry instead of failing', 'session_status', {}, (value) => {
    if (value.session.authorized !== true) return 'expected authorized=true for a present credential';
    if (value.session.expired !== true) return 'expected expired=true';
    if (value.canTrade !== false) return 'expected canTrade=false';
    if (value.limits?.maxLeverage !== 2) return 'expected the configured limits to be reported';
    if (JSON.stringify(value).includes('ab'.repeat(16))) return 'LEAKED session key material';
    if (JSON.stringify(value).includes('bm90LWEtcmVhbC1zZXNzaW9u')) return 'LEAKED session secret';
    // Attribution cannot be evaluated without a live session, and an unknown
    // gate must never read as permission to trade.
    if (value.builderAttribution !== null) return 'expected builderAttribution=null for a dead session';
    return null;
  });

  log('\nkill switch');
  await expectSuccess('halt_trading halts', 'halt_trading', { halted: true, reason: 'smoke check' }, (value) =>
    value.halt.halted === true ? null : 'expected halted=true',
  );
  await expectRefusal('place_order while halted', 'place_order', order, 'trading_halted', ['smoke check']);
  await expectRefusal('set_leverage while halted', 'set_leverage', { market: 'BTC-USD', leverage: 2 }, 'trading_halted', ['smoke check']);
  // Exits must stay possible while halted: this gets past the halt and stops at
  // the expired session, which proves the halt did not block it.
  await expectRefusal('reduce-only order passes the halt', 'place_order', { ...order, reduceOnly: true }, 'session_expired', []);
  await expectRefusal('cancel_all passes the halt', 'cancel_all', {}, 'session_expired', []);
  await expectSuccess('halt_trading resumes', 'halt_trading', { halted: false }, (value) =>
    value.halt.halted === false ? null : 'expected halted=false',
  );

  log('\npreview/confirm gate');
  // A token is only consumed after preflight passes, so that a valid token is
  // never burned on an order that was going to be refused anyway. With a dead
  // session the session refusal therefore comes first — which is the ordering we
  // want. The token lifecycle itself is covered by src/preview.test.ts.
  await expectRefusal('a made-up token still hits the session check first', 'place_order', { ...order, confirmationToken: 'pv_not_a_real_token' }, 'session_expired', ['npm run authorize']);
  await expectRefusal('a limit order with no price', 'place_order', { market: 'BTC-USD', side: 'buy', type: 'limit', size: 0.001, leverage: 1 }, 'validation', ['needs a price']);

  log(`\n${failures === 0 ? 'REFUSAL CHECKS OK' : `REFUSAL CHECKS FAILED (${failures})`}`);
} finally {
  await client.close().catch(() => {});
  rmSync(home, { recursive: true, force: true });
}

process.exit(failures === 0 ? 0 : 1);
