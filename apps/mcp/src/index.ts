/**
 * PerpsX MCP server (stdio).
 *
 * Lets an agent read Polymarket Perps market data, read the authorised
 * account, and place and cancel real orders — under limits this process
 * enforces rather than describes.
 *
 * stdout belongs to the protocol. Every diagnostic goes to stderr, and the
 * console methods are redirected below so a stray log from a dependency cannot
 * corrupt the JSON-RPC stream.
 */
import { builderFeeOrderGate, formatFeeRate } from './builder.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createContext } from './context.js';
import { registerReadTools } from './tools/read.js';
import { registerWriteTools } from './tools/write.js';
import { loadConfig } from './config.js';
import { loadCredentials, summarize } from './credentials.js';
import { readHalt } from './halt.js';
import { mcpHome } from './paths.js';
import { auditPath } from './audit.js';
import { redact } from './redact.js';

function log(message: string): void {
  process.stderr.write(`[perpsx-mcp] ${redact(message)}\n`);
}

/** Anything that would otherwise reach stdout and break the transport. */
function captureStdoutLogging(): void {
  const toStderr = (...parts: unknown[]) => {
    process.stderr.write(`${parts.map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' ')}\n`);
  };
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
  console.warn = toStderr;
  console.error = toStderr;
}

async function main(): Promise<void> {
  captureStdoutLogging();

  const ctx = createContext();
  const server = new McpServer(
    { name: 'perpsx', version: '0.1.0' },
    {
      instructions:
        'PerpsX trades Polymarket Perps with real money on a live account. Read tools are safe. '
        + 'place_order and close_position are two-step: the first call previews and returns a short-lived '
        + 'confirmationToken, the second call with that token submits. This server enforces its own notional, '
        + 'leverage, open-exposure and daily-loss limits and refuses with the numbers; it also has a halt flag '
        + '(halt_trading) that blocks new risk while still allowing exits. If a result says "unconfirmed", the order '
        + 'may be live: check get_open_orders and get_fills for its clientOrderId, and do not resubmit. '
        + 'Call session_status after a restart or an unconfirmed order.',
    },
  );

  registerReadTools(server, ctx);
  registerWriteTools(server, ctx);

  // Startup state, to stderr, so a misconfiguration is obvious in the client's
  // server log rather than only on the first tool call.
  log(`home ${mcpHome()}`);
  log(`audit log ${auditPath()}`);
  try {
    const session = summarize(loadCredentials());
    log(
      `account ${session.wallet} (signer ${session.signer}, walletType ${session.walletType}); `
        + `session ${session.expired ? 'EXPIRED' : 'valid'} until ${session.sessionExpiresAt}`,
    );
    if (session.expired) log('account and trading tools will refuse until `npm run authorize -w @polyperp/mcp` is run again');
    else if (session.expiringSoon) log('session expires within the hour');
  } catch (error) {
    log(`not authorised: ${(error as Error).message}`);
    log('market-data tools still work; account reads and all trading tools will refuse');
  }
  try {
    const config = loadConfig();
    log(
      `limits: maxNotionalPerOrder $${config.maxNotionalPerOrder}, maxLeverage ${config.maxLeverage}x, `
        + `maxOpenNotional $${config.maxOpenNotional}, dailyLossLimit $${config.dailyLossLimit}, `
        + `allowedMarkets ${config.allowedMarkets == null ? 'any' : config.allowedMarkets.join(',') || '(none)'}, `
        + `previewTtl ${config.previewTtlMs}ms`,
    );
  } catch (error) {
    log(`NO RISK CONFIG: ${(error as Error).message}`);
    log('every write tool will refuse until a config exists — this is deliberate, a missing config is not "unlimited"');
  }
  const halt = readHalt();
  if (halt.halted) log(`TRADING HALTED${halt.reason ? `: ${halt.reason}` : ''}`);

  // The attribution gate is the one refusal an operator cannot predict from
  // their own config, so say where it stands before the agent runs into it.
  try {
    const builder = await ctx.venue.refreshBuilderPolicy();
    const gate = builderFeeOrderGate(builder, false);
    if (gate === 'allow') {
      const rate = builder.selfBuilderAccount
        ? 'trading as the builder account, so no attribution'
        : builder.settings
          ? `attributed, fee ${formatFeeRate(builder.settings.feeRate)}`
          : 'attribution not required';
      log(`builder attribution: ok (${rate})`);
    } else {
      log(`NEW ORDERS BLOCKED by builder attribution (${gate})`);
      log('reducing and closing a position still work; call session_status for the detail');
    }
  } catch {
    // An unauthorised or expired session already logged above; the gate is
    // re-evaluated on every order either way.
  }
  const unresolved = ctx.orders.unresolved();
  if (unresolved.length > 0) {
    log(
      `${unresolved.length} order(s) from a previous run are unresolved: `
        + unresolved.map((record) => `${record.clientOrderId} (${record.status})`).join(', ')
        + ' — call session_status, then check get_open_orders / get_fills before placing anything',
    );
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    log(`${signal}: closing session`);
    await ctx.venue.closeSession();
    await server.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await server.connect(new StdioServerTransport());
  log('ready on stdio');
}

main().catch((error: unknown) => {
  process.stderr.write(`[perpsx-mcp] fatal: ${redact(error instanceof Error ? error.stack ?? error.message : String(error))}\n`);
  process.exit(1);
});
