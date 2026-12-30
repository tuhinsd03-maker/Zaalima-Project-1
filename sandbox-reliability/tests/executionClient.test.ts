import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dockerAvailable } from "../src/container/runInContainer.js";
import { createExecutionServer } from "../src/service/executionService.js";
import { executeRemote, toStepOutcome } from "../src/integration/executionClient.js";

const hasDocker = await dockerAvailable();

describe("toStepOutcome (Week 3 Day 6)", () => {
  it("maps a success to COMPLETED / OK", () => {
    const outcome = toStepOutcome({
      ok: true,
      exitCode: 0,
      stdout: "hi\n",
      stderr: "",
      timedOut: false,
      durationMs: 10,
      errorCode: "OK",
      error: null,
    });
    expect(outcome).toMatchObject({ status: "COMPLETED", reason: "OK", error: null });
    expect(outcome.output).toEqual({ stdout: "hi\n", exitCode: 0, durationMs: 10 });
  });

  it("maps a command failure to FAILED / ERROR", () => {
    const outcome = toStepOutcome({
      ok: false,
      exitCode: 7,
      stdout: "",
      stderr: "boom",
      timedOut: false,
      durationMs: 5,
      errorCode: "COMMAND_FAILED",
      error: "boom",
    });
    expect(outcome).toMatchObject({ status: "FAILED", reason: "ERROR", error: "boom" });
  });

  it("maps a timeout to FAILED / TIMEOUT", () => {
    const outcome = toStepOutcome({
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      timedOut: true,
      durationMs: 4000,
      errorCode: "TIMEOUT",
      error: "timed out after 4000ms",
    });
    expect(outcome).toMatchObject({ status: "FAILED", reason: "TIMEOUT" });
  });
});

describe("executeRemote failure handling (Week 3 Day 6)", () => {
  it("returns ok false when the service is unreachable, without throwing", async () => {
    // Port 1 is almost never open, so the connection is refused.
    const result = await executeRemote("http://127.0.0.1:1", { image: "alpine:3.20" });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.errorCode).toBe("SERVICE_ERROR");
    expect(result.error).toMatch(/unreachable/);
  });

  it("returns the client-side timeout as timedOut when the service never answers", async () => {
    const hangingFetch = ((_url: string, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;

    const result = await executeRemote(
      "http://example.invalid",
      { image: "alpine:3.20", timeoutMs: 1 },
      { fetch: hangingFetch, marginMs: 50 },
    );

    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
    expect(result.error).toMatch(/timed out waiting/);
  });
});

describe("executeRemote against the real service (Week 3 Day 6)", () => {
  const server = createExecutionServer();
  let base = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("reports a service validation error (400) as ok false with the reason", async () => {
    const result = await executeRemote(base, { image: "" });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/service returned 400/);
    expect(result.error).toMatch(/image must be a non-empty string/);
  });

  it.skipIf(!hasDocker)("success: a finished command becomes COMPLETED", async () => {
    const result = await executeRemote(base, {
      image: "alpine:3.20",
      command: ["echo", "day6-success"],
    });

    expect(result.ok).toBe(true);
    expect(result.stdout.trim()).toBe("day6-success");
    expect(toStepOutcome(result)).toMatchObject({ status: "COMPLETED", reason: "OK" });
  }, 120_000);

  it.skipIf(!hasDocker)("failure: a failing command becomes FAILED with its exit code", async () => {
    const result = await executeRemote(base, {
      image: "alpine:3.20",
      command: ["sh", "-c", "exit 7"],
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(7);
    expect(toStepOutcome(result)).toMatchObject({ status: "FAILED", reason: "ERROR" });
  }, 120_000);

  it.skipIf(!hasDocker)("timeout: a slow command becomes FAILED / TIMEOUT", async () => {
    const result = await executeRemote(base, {
      image: "alpine:3.20",
      command: ["sleep", "60"],
      timeoutMs: 4_000,
    });

    expect(result.timedOut).toBe(true);
    expect(toStepOutcome(result)).toMatchObject({ status: "FAILED", reason: "TIMEOUT" });
  }, 120_000);
});
