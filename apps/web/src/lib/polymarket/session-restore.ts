/** A UI deadline must not cancel a Polymarket operation with an unknown result. */
export const SESSION_RESTORE_UI_TIMEOUT_MS = 20_000;
export const SESSION_LOCK_WAIT_TIMEOUT_MS = 15_000;
export const BETA_SESSION_TIMEOUT_MS = 10_000;

/** Keep the prewarmed SecureClient and session restore on the same Perps account. */
export function resolveSessionAccount(
  signer: string,
  explicit?: string | null,
  mapped?: string | null,
  saved?: string | null,
): string {
  return explicit ?? mapped ?? saved ?? signer;
}

export type SessionWaitResult<T> =
  | { status: 'completed'; value: T }
  | { status: 'failed'; error: unknown }
  | { status: 'timed_out' };

/**
 * Stop the UI from waiting forever without cancelling or releasing the caller's
 * actual in-flight operation. The original Promise remains observed after the
 * deadline, so a late rejection cannot become an unhandled rejection.
 */
export function waitForSessionUi<T>(
  operation: Promise<T>,
  timeoutMs: number,
  onTimeout: () => void,
): Promise<SessionWaitResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = operation.then<SessionWaitResult<T>, SessionWaitResult<T>>(
    (value) => ({ status: 'completed', value }),
    (error: unknown) => ({ status: 'failed', error }),
  );
  const timeout = new Promise<SessionWaitResult<T>>((resolve) => {
    timer = setTimeout(() => {
      onTimeout();
      resolve({ status: 'timed_out' });
    }, timeoutMs);
  });
  return Promise.race([settled, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Safely bound waiting for another tab's Web Lock; never time out its owner. */
export async function withBoundedSessionLock<T>(
  signer: string,
  run: () => Promise<T>,
  locks: LockManager | undefined,
  timeoutMs: number,
): Promise<T> {
  if (!locks) return run();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await locks.request(
      `perpsx-session:${signer}`,
      { signal: controller.signal },
      run,
    ) as T;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new SessionLockWaitTimeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export class SessionLockWaitTimeoutError extends Error {
  constructor() {
    super('Another PerpsX tab is still opening this trading session. Wait for it to finish, then retry.');
    this.name = 'SessionLockWaitTimeoutError';
  }
}
