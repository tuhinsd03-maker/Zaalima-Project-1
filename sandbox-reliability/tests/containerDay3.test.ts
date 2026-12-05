import { afterEach, describe, expect, it } from "vitest";
import {
  cleanupTenantContainers,
  dockerAvailable,
  listManagedContainers,
  runInContainer,
  runManyInParallel,
  sweepLeftoverContainers,
} from "../src/container/runInContainer.js";

const hasDocker = await dockerAvailable();
const TENANT = "day3-parallel";

afterEach(async () => {
  if (!hasDocker) return;
  try {
    await cleanupTenantContainers(TENANT);
  } catch {
    // Docker may be busy after parallel runs. Next test or sweep can clean up.
  }
}, 90_000);

describe("clear error codes (Security week Day 3)", () => {
  it("returns INVALID_LIMITS without starting a container", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      limits: { memoryMb: 1 },
      tenantId: TENANT,
    });

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("INVALID_LIMITS");
    expect(result.error).toMatch(/invalid limits/);
  });

  it("returns INVALID_ISOLATION for a bad tenant id", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      tenantId: "Bad Tenant!!",
    });

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("INVALID_ISOLATION");
  });

  it.skipIf(!hasDocker)("returns TIMEOUT for a stopped long job", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sleep", "60"],
      timeoutMs: 4_000,
      tenantId: TENANT,
      executionId: "day3-timeout",
    });

    expect(result.errorCode).toBe("TIMEOUT");
    expect(result.timedOut).toBe(true);
  }, 120_000);

  it.skipIf(!hasDocker)("returns START_FAILED for a bad image name", async () => {
    const result = await runInContainer({
      image: "Bad Image!!",
      tenantId: TENANT,
      executionId: "day3-start",
      timeoutMs: 60_000,
    });

    expect(result.errorCode).toBe("START_FAILED");
    expect(result.startFailed).toBe(true);
  }, 120_000);

  it.skipIf(!hasDocker)("returns COMMAND_FAILED for a non-zero exit", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "exit 7"],
      tenantId: TENANT,
      executionId: "day3-cmd",
      timeoutMs: 60_000,
    });

    expect(result.errorCode).toBe("COMMAND_FAILED");
    expect(result.exitCode).toBe(7);
  }, 120_000);

  it.skipIf(!hasDocker)("returns OK for a successful command", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "day3"],
      tenantId: TENANT,
      executionId: "day3-ok",
      timeoutMs: 60_000,
    });

    expect(result.errorCode).toBe("OK");
    expect(result.ok).toBe(true);
  }, 120_000);
});

describe("parallel runs (Security week Day 3)", () => {
  it.skipIf(!hasDocker)("runs 5 jobs at the same time and returns one result each", async () => {
    const results = await runManyInParallel(
      Array.from({ length: 5 }, (_, i) => ({
        image: "alpine:3.20",
        command: ["echo", `job-${i}`],
        tenantId: TENANT,
        executionId: `day3-p-${i}`,
        timeoutMs: 60_000,
      })),
    );

    expect(results).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      expect(results[i].ok).toBe(true);
      expect(results[i].errorCode).toBe("OK");
      expect(results[i].stdout.trim()).toBe(`job-${i}`);
      expect(results[i].executionId).toBe(`day3-p-${i}`);
    }
  }, 180_000);
});

describe("startup sweep (Security week Day 3)", () => {
  it.skipIf(!hasDocker)("removes leftover managed containers from a previous crash", async () => {
    const leftover = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "leftover"],
      remove: false,
      tenantId: TENANT,
      executionId: "day3-leftover",
      timeoutMs: 60_000,
    });

    expect(leftover.ok).toBe(true);
    expect(await listManagedContainers()).toContain(leftover.containerName);

    const sweep = await sweepLeftoverContainers();
    expect(sweep.removed).toContain(leftover.containerName);
    expect(await listManagedContainers()).not.toContain(leftover.containerName);
  }, 120_000);
});
