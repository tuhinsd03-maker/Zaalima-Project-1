export type RetryPolicy = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  factor: number;
  retryOnStatus: number[];
};

export const DEFAULT_RETRY: RetryPolicy = {
  maxAttempts: 4,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  factor: 2,
  retryOnStatus: [408, 429, 500, 502, 503, 504],
};

export class StepError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "StepError";
    this.status = status;
  }
}

const NETWORK_HINTS = ["network", "econnreset", "econnrefused", "etimedout", "fetch failed", "socket hang up"];

export function isRetryable(error: unknown, policy: RetryPolicy = DEFAULT_RETRY): boolean {
  if (error instanceof StepError) {
    if (error.status === undefined) return true;
    return policy.retryOnStatus.includes(error.status);
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return NETWORK_HINTS.some((hint) => msg.includes(hint));
  }
  return false;
}

/** Full jitter: wait a random time between 0 and the exponential delay, capped. */
export function backoffDelayMs(
  failedAttempt: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  const exp = Math.min(
    policy.baseDelayMs * policy.factor ** (failedAttempt - 1),
    policy.maxDelayMs,
  );
  return Math.floor(random() * exp);
}

export type RetryOutcome<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; error: string; attempts: number; retryable: boolean };

export type RetryOptions = {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

/**
 * Runs `fn` until it succeeds or the policy says stop.
 * Retries only transient errors. 400/404 fail on the first attempt.
 */
export async function executeWithRetry<T>(
  fn: (attempt: number) => Promise<T>,
  policy: Partial<RetryPolicy> = {},
  options: RetryOptions = {},
): Promise<RetryOutcome<T>> {
  const p: RetryPolicy = { ...DEFAULT_RETRY, ...policy };
  if (p.maxAttempts < 1) {
    return { ok: false, error: "maxAttempts must be at least 1", attempts: 0, retryable: false };
  }

  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;
  let lastError = "unknown error";
  let lastRetryable = false;

  for (let attempt = 1; attempt <= p.maxAttempts; attempt++) {
    try {
      const value = await fn(attempt);
      return { ok: true, value, attempts: attempt };
    } catch (err) {
      lastRetryable = isRetryable(err, p);
      lastError = err instanceof Error ? err.message : String(err);
      const canTryAgain = lastRetryable && attempt < p.maxAttempts;
      if (!canTryAgain) {
        return { ok: false, error: lastError, attempts: attempt, retryable: lastRetryable };
      }
      await sleep(backoffDelayMs(attempt, p, random));
    }
  }

  return { ok: false, error: lastError, attempts: p.maxAttempts, retryable: lastRetryable };
}
