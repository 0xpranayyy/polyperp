import { describe, expect, it, vi } from 'vitest';
import { resolveSessionAccount, SESSION_LOCK_WAIT_TIMEOUT_MS, SESSION_RESTORE_UI_TIMEOUT_MS, waitForSessionUi, withBoundedSessionLock } from './session-restore';

describe('resolveSessionAccount', () => {
  it('uses the same account precedence for SecureClient prewarming and restore', () => {
    expect(resolveSessionAccount('signer', null, 'mapped', 'saved')).toBe('mapped');
    expect(resolveSessionAccount('signer', null, null, 'saved')).toBe('saved');
    expect(resolveSessionAccount('signer', null, null, null)).toBe('signer');
    expect(resolveSessionAccount('signer', 'explicit', 'mapped', 'saved')).toBe('explicit');
  });
});

describe('waitForSessionUi', () => {
  it('returns a bounded timeout without cancelling the original operation', async () => {
    vi.useFakeTimers();
    let resolveOperation!: (value: string) => void;
    const operation = new Promise<string>((resolve) => { resolveOperation = resolve; });
    const timedOut = vi.fn();
    const waiting = waitForSessionUi(operation, SESSION_RESTORE_UI_TIMEOUT_MS, timedOut);

    await vi.advanceTimersByTimeAsync(SESSION_RESTORE_UI_TIMEOUT_MS);
    await expect(waiting).resolves.toEqual({ status: 'timed_out' });
    expect(timedOut).toHaveBeenCalledOnce();

    resolveOperation('late session');
    await expect(operation).resolves.toBe('late session');
    vi.useRealTimers();
  });

  it('returns a late rejection as a handled result', async () => {
    await expect(waitForSessionUi(Promise.reject(new Error('venue unavailable')), 100, vi.fn()))
      .resolves.toMatchObject({ status: 'failed' });
  });
});

describe('withBoundedSessionLock', () => {
  it('does not invoke the callback if the lock cannot be acquired before timeout', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => 'opened');
    const locks = {
      request: (_name: string, options: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    } as unknown as LockManager;
    const waiting = withBoundedSessionLock('0xabc', run, locks, SESSION_LOCK_WAIT_TIMEOUT_MS);
    const rejected = expect(waiting).rejects.toMatchObject({ name: 'SessionLockWaitTimeoutError' });
    await vi.advanceTimersByTimeAsync(SESSION_LOCK_WAIT_TIMEOUT_MS);
    await rejected;
    expect(run).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('keeps the lock held until the SDK operation settles', async () => {
    let resolveOperation!: (value: string) => void;
    const operation = new Promise<string>((resolve) => { resolveOperation = resolve; });
    let lockReleased = false;
    const locks = {
      request: async (_name: string, _options: unknown, callback: () => Promise<string>) => {
        try { return await callback(); } finally { lockReleased = true; }
      },
    } as unknown as LockManager;

    const waiting = withBoundedSessionLock('0xabc', () => operation, locks, 10);
    await Promise.resolve();
    expect(lockReleased).toBe(false);
    resolveOperation('opened');
    await expect(waiting).resolves.toBe('opened');
    expect(lockReleased).toBe(true);
  });
});
