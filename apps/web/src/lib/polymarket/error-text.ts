/** Collect only error-shaped fields for matching known failures; never display this text. */
export function errorTextForMatching(error: unknown): string {
  const queue: unknown[] = [error];
  const seen = new Set<object>();
  const parts: string[] = [];

  while (queue.length && parts.join(' ').length < 4_000) {
    const current = queue.shift();
    if (typeof current === 'string') {
      parts.push(current.slice(0, 1_000));
      continue;
    }
    if (typeof current === 'number' || typeof current === 'bigint') {
      parts.push(String(current));
      continue;
    }
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);

    const value = current as Record<string, unknown>;
    for (const key of ['message', 'error', 'code', 'status', 'details', 'body', 'data', 'cause', 'response']) {
      if (key in value) queue.push(value[key]);
    }
  }

  return parts.join(' ').slice(0, 4_000);
}
