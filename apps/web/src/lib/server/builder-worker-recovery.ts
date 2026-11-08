/** No credentials or response bodies are included in errors or retry logs. */
export class BuilderApiError extends Error {
  constructor(public readonly status: number) {
    super(`Polymarket Perps API returned HTTP ${status}.`);
  }
}

export function verificationRetryDelay(error: unknown): number | null {
  if (error instanceof BuilderApiError) {
    // Invalid/expired credentials require operator renewal. Keep the worker
    // alive without exhausting the host restart policy or hammering the API.
    if (error.status === 401 || error.status === 403) return 5 * 60_000;
    if (error.status === 429 || error.status >= 500) return 60_000;
  }
  if (error instanceof TypeError || (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))) return 60_000;
  return null; // Account mismatch and invalid response shapes fail closed.
}

export async function verifyBuilderWithRecovery(options: {
  verify: () => Promise<void>;
  stopped: () => boolean;
  wait: (milliseconds: number) => Promise<void>;
  failed: (error: unknown, retryMs: number | null) => Promise<void>;
}): Promise<boolean> {
  while (!options.stopped()) {
    try {
      await options.verify();
      return !options.stopped();
    } catch (error) {
      const retryMs = verificationRetryDelay(error);
      await options.failed(error, retryMs);
      if (retryMs === null) throw error;
      await options.wait(retryMs);
    }
  }
  return false;
}
