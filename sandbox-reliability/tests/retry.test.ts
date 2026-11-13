import { describe, it, expect } from "vitest";
import {
  StepError,
  backoffDelayMs,
  executeWithRetry,
  isRetryable,
  type RetryPolicy,
} from "../src/retry/retry.js";

const fast: Partial<RetryPolicy> = {
  maxAttempts: 4,
  baseDelayMs: 1000,
  maxDelayMs: 8000,
  factor: 2,
};

function noWait() {
  const waits: number[] = [];
  return {
    waits,
    sleep: async (ms: number) => {
      waits.push(ms);
    },
    random: () => 1, // full jitter at the top of the range, so delays are exact
  };
}

describe("isRetryable", () => {
  it("retries server and rate-limit errors", () => {
    expect(isRetryable(new StepError("down", 503))).toBe(true);
    expect(isRetryable(new StepError("slow down", 429))).toBe(true);
  });

  it("does not retry client errors", () => {
    expect(isRetryable(new StepError("bad request", 400))).toBe(false);
    expect(isRetryable(new StepError("missing", 404))).toBe(false);
  });

  it("retries network failures", () => {
    expect(isRetryable(new Error("fetch failed"))).toBe(true);
    expect(isRetryable(new Error("connect ECONNRESET"))).toBe(true);
  });
});

describe("backoffDelayMs", () => {
  const policy: RetryPolicy = {
    maxAttempts: 5,
    baseDelayMs: 1000,
    maxDelayMs: 4000,
    factor: 2,
    retryOnStatus: [],
  };

  it("doubles the wait, then stops at the cap", () => {
    expect(backoffDelayMs(1, policy, () => 1)).toBe(1000);
    expect(backoffDelayMs(2, policy, () => 1)).toBe(2000);
    expect(backoffDelayMs(3, policy, () => 1)).toBe(4000);
    expect(backoffDelayMs(4, policy, () => 1)).toBe(4000);
  });
});

describe("executeWithRetry", () => {
  it("returns on the first success and does not wait", async () => {
    const clock = noWait();
    const r = await executeWithRetry(async () => "sent", fast, clock);
    expect(r).toEqual({ ok: true, value: "sent", attempts: 1 });
    expect(clock.waits).toEqual([]);
  });

  it("retries a 503, then succeeds", async () => {
    const clock = noWait();
    let calls = 0;
    const r = await executeWithRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new StepError("email api down", 503);
        return "email sent";
      },
      fast,
      clock,
    );
    expect(r).toEqual({ ok: true, value: "email sent", attempts: 3 });
    expect(clock.waits).toEqual([1000, 2000]);
  });

  it("stops immediately on a 400", async () => {
    const clock = noWait();
    let calls = 0;
    const r = await executeWithRetry(
      async () => {
        calls += 1;
        throw new StepError("invalid email", 400);
      },
      fast,
      clock,
    );
    expect(r).toMatchObject({ ok: false, attempts: 1, retryable: false });
    expect(calls).toBe(1);
    expect(clock.waits).toEqual([]);
  });

  it("uses every attempt when the error stays retryable", async () => {
    const clock = noWait();
    const r = await executeWithRetry(
      async () => {
        throw new StepError("still down", 500);
      },
      { ...fast, maxAttempts: 3 },
      clock,
    );
    expect(r).toMatchObject({ ok: false, attempts: 3, retryable: true, error: "still down" });
    expect(clock.waits).toEqual([1000, 2000]);
  });
});
