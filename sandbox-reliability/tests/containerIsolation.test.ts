import { afterEach, describe, expect, it } from "vitest";
import {
  checkIsolationId,
  cleanupTenantContainers,
  dockerAvailable,
  isolationLabelArgs,
  listContainersForTenant,
  runInContainer,
} from "../src/container/runInContainer.js";

const hasDocker = await dockerAvailable();

const TEST_TENANTS = ["acme-day2", "beta-day2"] as const;

afterEach(async () => {
  if (!hasDocker) return;
  try {
    for (const tenantId of TEST_TENANTS) {
      await cleanupTenantContainers(tenantId);
    }
  } catch {
    // Docker may be busy after parallel runs. Next test or sweep can clean up.
  }
}, 90_000);
describe("tenant isolation helpers (Security week Day 2)", () => {
  it("accepts safe tenant and execution ids", () => {
    expect(checkIsolationId("tenantId", "acme")).toBeNull();
    expect(checkIsolationId("executionId", "exec_01")).toBeNull();
    expect(checkIsolationId("tenantId", "Bad Id!!")).toMatch(/may only use/);
    expect(checkIsolationId("executionId", "")).toMatch(/1 to 64/);
  });

  it("builds Docker labels for tenant and execution", () => {
    expect(isolationLabelArgs("acme", "exec_1")).toEqual([
      "--label",
      "zalima.managed=true",
      "--label",
      "zalima.tenant=acme",
      "--label",
      "zalima.execution=exec_1",
    ]);
  });

  it("rejects a bad tenant id without starting a container", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      tenantId: "Bad Tenant!!",
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/invalid isolation: tenantId/);
  });
});

describe("tenant-scoped list and cleanup (Security week Day 2)", () => {
  it.skipIf(!hasDocker)("stamps tenant and execution on the result", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "ok"],
      tenantId: "acme-day2",
      executionId: "exec_stamp",
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.tenantId).toBe("acme-day2");
    expect(result.executionId).toBe("exec_stamp");
    expect(result.containerName).toMatch(/^zalima-acme-day2-/);
  }, 120_000);

  it.skipIf(!hasDocker)("lists only the containers that belong to that tenant", async () => {
    const [acme, beta] = await Promise.all([
      runInContainer({
        image: "alpine:3.20",
        command: ["echo", "acme"],
        remove: false,
        tenantId: "acme-day2",
        executionId: "exec_acme",
        timeoutMs: 60_000,
      }),
      runInContainer({
        image: "alpine:3.20",
        command: ["echo", "beta"],
        remove: false,
        tenantId: "beta-day2",
        executionId: "exec_beta",
        timeoutMs: 60_000,
      }),
    ]);

    expect(acme.ok).toBe(true);
    expect(beta.ok).toBe(true);

    const acmeList = await listContainersForTenant("acme-day2");
    const betaList = await listContainersForTenant("beta-day2");

    expect(acmeList).toContain(acme.containerName);
    expect(acmeList).not.toContain(beta.containerName);
    expect(betaList).toContain(beta.containerName);
    expect(betaList).not.toContain(acme.containerName);
  }, 180_000);

  it.skipIf(!hasDocker)("cleanup for one tenant does not remove another tenant's containers", async () => {
    const [acme, beta] = await Promise.all([
      runInContainer({
        image: "alpine:3.20",
        command: ["echo", "acme"],
        remove: false,
        tenantId: "acme-day2",
        executionId: "exec_acme_clean",
        timeoutMs: 60_000,
      }),
      runInContainer({
        image: "alpine:3.20",
        command: ["echo", "beta"],
        remove: false,
        tenantId: "beta-day2",
        executionId: "exec_beta_clean",
        timeoutMs: 60_000,
      }),
    ]);

    expect(acme.ok).toBe(true);
    expect(beta.ok).toBe(true);

    const cleaned = await cleanupTenantContainers("acme-day2");
    expect(cleaned.removed).toContain(acme.containerName);
    expect(cleaned.removed).not.toContain(beta.containerName);

    expect(await listContainersForTenant("acme-day2")).not.toContain(acme.containerName);
    expect(await listContainersForTenant("beta-day2")).toContain(beta.containerName);
  }, 180_000);
});
