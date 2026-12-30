import { describe, expect, it } from "vitest";
import { SECURITY_ARGS, dockerAvailable, runInContainer } from "../src/container/runInContainer.js";

const hasDocker = await dockerAvailable();

describe("container security defaults (Security week Day 1)", () => {
  it("includes the security flags in every run", () => {
    expect(SECURITY_ARGS).toEqual(
      expect.arrayContaining([
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--read-only",
        "--user",
        "65534:65534",
      ]),
    );
  });

  it.skipIf(!hasDocker)("runs the job as a non-root user", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "id -u"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout.trim()).toBe("65534");
  }, 120_000);

  it.skipIf(!hasDocker)("drops all Linux capabilities", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "grep CapEff /proc/self/status"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout).toMatch(/CapEff:\s+0000000000000000/);
  }, 120_000);

  it.skipIf(!hasDocker)("sets no-new-privileges so the job cannot gain privileges", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "grep NoNewPrivs /proc/self/status"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout).toMatch(/NoNewPrivs:\s+1/);
  }, 120_000);

  it.skipIf(!hasDocker)("blocks writes to the root filesystem", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "echo hacked > /etc/zalima-test"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.stderr).toMatch(/read-only file system/i);
  }, 120_000);

  it.skipIf(!hasDocker)("allows a small writable /tmp", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "echo day1 > /tmp/t && cat /tmp/t"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout.trim()).toBe("day1");
  }, 120_000);

  it.skipIf(!hasDocker)("does not allow running a program from /tmp", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "printf '#!/bin/sh\\necho ran\\n' > /tmp/run.sh && chmod +x /tmp/run.sh && /tmp/run.sh"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.stdout).not.toMatch(/ran/);
  }, 120_000);
});
