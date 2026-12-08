/**
 * Tool results.
 *
 * Every result is JSON text: an agent reads it, and a number it did not ask for
 * is cheaper than a round trip. Errors carry their code and the numbers behind
 * the refusal, and go out with `isError` so the client does not read a refusal
 * as data.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ToolError, toToolError } from './errors.js';
import { audit, newAttemptId } from './audit.js';
import { redact } from './redact.js';

export function ok(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

export function failure(error: ToolError): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: error.code, message: error.message, ...(error.data ? { details: error.data } : {}) }, null, 2),
      },
    ],
  };
}

/**
 * Read tools: no audit line (they change nothing, and a log of reads would be
 * noise in the record of what the agent actually did), errors normalised.
 */
export function readTool<A>(run: (args: A) => Promise<unknown>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return ok(await run(args));
    } catch (error) {
      const toolError = toToolError(error);
      process.stderr.write(`[perpsx-mcp] read failed (${toolError.code}): ${redact(toolError.message)}\n`);
      return failure(toolError);
    }
  };
}

/**
 * Write tools: an `attempt` line before anything is tried and an outcome line
 * after, both in the append-only log, so a crash between them is itself
 * evidence.
 */
export function writeTool<A>(
  name: string,
  run: (args: A, attemptId: string) => Promise<{ value: unknown; clientOrderId?: string; detail?: string }>,
) {
  return async (args: A): Promise<CallToolResult> => {
    const attemptId = newAttemptId();
    audit({ tool: name, phase: 'attempt', attemptId, params: args });
    try {
      const result = await run(args, attemptId);
      audit({
        tool: name,
        phase: 'ok',
        attemptId,
        ...(result.clientOrderId ? { clientOrderId: result.clientOrderId } : {}),
        ...(result.detail ? { detail: result.detail } : {}),
      });
      return ok(result.value);
    } catch (error) {
      const toolError = toToolError(error);
      const refused = isRefusal(toolError);
      audit({
        tool: name,
        phase: toolError.code === 'unconfirmed' ? 'unconfirmed' : refused ? 'refused' : 'error',
        attemptId,
        ...(typeof toolError.data?.clientOrderId === 'string' ? { clientOrderId: toolError.data.clientOrderId } : {}),
        detail: toolError.message,
      });
      process.stderr.write(`[perpsx-mcp] ${name} ${refused ? 'refused' : 'failed'}: ${redact(toolError.message)}\n`);
      return failure(toolError);
    }
  };
}

function isRefusal(error: ToolError): boolean {
  return (
    error.code === 'risk_limit'
    || error.code === 'trading_halted'
    || error.code === 'market_not_allowed'
    || error.code === 'duplicate_order'
    || error.code === 'preview_required'
    || error.code === 'preview_expired'
    || error.code === 'preview_mismatch'
    || error.code === 'validation'
    || error.code === 'config_missing'
    || error.code === 'config_invalid'
  );
}
