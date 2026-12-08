import { chmodSync, closeSync, existsSync, mkdirSync, openSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

/** 0600 for anything that could hold a secret, 0700 for the directory. */
export const SECRET_FILE_MODE = 0o600;
export const SECRET_DIR_MODE = 0o700;

export function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: SECRET_DIR_MODE });
}

/**
 * Write via a temp file in the same directory, then rename. A crash leaves
 * either the old file or the new one, never a half-written one — which is what
 * makes the order-state file safe to trust after a restart.
 */
export function writeJsonFile(path: string, value: unknown): void {
  ensureDir(dirname(path));
  const tmp = `${path}.tmp-${process.pid}`;
  const fd = openSync(tmp, 'w', SECRET_FILE_MODE);
  try {
    writeSync(fd, `${JSON.stringify(value, null, 2)}\n`);
  } finally {
    closeSync(fd);
  }
  chmodSync(tmp, SECRET_FILE_MODE);
  renameSync(tmp, path);
}

/** Append one line, creating the file 0600 if it does not exist yet. */
export function appendLine(path: string, line: string): void {
  ensureDir(dirname(path));
  const existed = existsSync(path);
  writeFileSync(path, `${line}\n`, { flag: 'a', mode: SECRET_FILE_MODE });
  if (!existed) chmodSync(path, SECRET_FILE_MODE);
}

/** Permission bits of a file, or null when it does not exist. */
export function fileMode(path: string): number | null {
  try {
    return statSync(path).mode & 0o777;
  } catch {
    return null;
  }
}
