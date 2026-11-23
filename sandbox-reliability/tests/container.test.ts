import { beforeAll, describe, expect, it } from "vitest";
import {
  dockerAvailable,
  resolveDockerBin,
  runInContainer,
} from "../src/container/runInContainer.js";

const hasDocker = await dockerAvailable();

describe("runInContainer (Week 3 Day 1)", () => {
  beforeAll(() => {
    if (!hasDocker) {
      console.warn(
        `Docker engine not available (bin=${resolveDockerBin()}). Skipping container tests.`,
      );
    }
  });

  it.skipIf(!hasDocker)("runs hello-world and returns stdout", async () => {
    const result = await runInContainer({ image: "hello-world" });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/Hello from Docker/i);
    expect(result.durationMs).toBeGreaterThan(0);
  }, 120_000);

  it.skipIf(!hasDocker)("runs a custom command in alpine", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "week3-day1"],
    });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe("week3-day1");
  }, 180_000);

  it.skipIf(!hasDocker)("returns a non-zero exit code for a failing command", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "exit 7"],
    });
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(7);
  }, 120_000);

  it("resolves a docker binary path string", () => {
    expect(typeof resolveDockerBin()).toBe("string");
    expect(resolveDockerBin().length).toBeGreaterThan(0);
  });
});
