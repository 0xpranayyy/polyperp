/**
 * Where this server keeps state. Everything lives outside the repository so a
 * credential can never be committed: `PERPSX_MCP_HOME`, or `~/.perpsx-mcp`.
 */
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function mcpHome(): string {
  const override = process.env.PERPSX_MCP_HOME?.trim();
  return override ? resolve(override) : join(homedir(), '.perpsx-mcp');
}

export const CREDENTIALS_FILE = 'credentials.json';
export const CONFIG_FILE = 'config.json';
export const HALT_FILE = 'halt.json';
export const ORDER_STATE_FILE = 'orders.json';
export const AUDIT_FILE = 'audit.log';

export function homeFile(name: string): string {
  return join(mcpHome(), name);
}
