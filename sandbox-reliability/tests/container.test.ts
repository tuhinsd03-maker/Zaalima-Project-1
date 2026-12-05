import { beforeAll, describe, expect, it } from "vitest";
import {
  containerExists,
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
    const result = await runInContainer({ image: "hello-world", timeoutMs: 60_000 });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
    expect(result.stdout).toMatch(/Hello from Docker/i);
    expect(result.durationMs).toBeGreaterThan(0);
  }, 120_000);

  it.skipIf(!hasDocker)("runs a custom command in alpine", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "week3-day1"],
      timeoutMs: 60_000,
    });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe("week3-day1");
  }, 180_000);

  it.skipIf(!hasDocker)("returns a non-zero exit code for a failing command", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "exit 7"],
      timeoutMs: 60_000,
    });
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(7);
    expect(result.timedOut).toBe(false);
  }, 120_000);

  it("resolves a docker binary path string", () => {
    expect(typeof resolveDockerBin()).toBe("string");
    expect(resolveDockerBin().length).toBeGreaterThan(0);
  });
});

describe("runInContainer timeout (Week 3 Day 2)", () => {
  it.skipIf(!hasDocker)("stops a long-running container at the timeout", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sleep", "60"],
      timeoutMs: 4_000,
    });

    expect(result.timedOut).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.error).toMatch(/timed out/i);
    expect(result.durationMs).toBeLessThan(30_000);
  }, 120_000);

  it.skipIf(!hasDocker)("removes the container after a timeout", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sleep", "60"],
      timeoutMs: 4_000,
    });

    expect(result.timedOut).toBe(true);

    // Docker can be slow under load; wait briefly then check again.
    let exists = await containerExists(result.containerName);
    if (exists) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      exists = await containerExists(result.containerName);
    }
    expect(exists).toBe(false);
  }, 120_000);

  it.skipIf(!hasDocker)("does not mark a fast command as timed out", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["echo", "in-time"],
      timeoutMs: 60_000,
    });

    expect(result.timedOut).toBe(false);
    expect(result.ok).toBe(true);
    expect(result.stdout.trim()).toBe("in-time");
  }, 120_000);
});

describe("runInContainer cleanup and start failures (Week 3 Day 3)", () => {
  it.skipIf(!hasDocker)("reports a bad image name as a start failure and leaves no container", async () => {
    const result = await runInContainer({
      image: "Bad Image!!",
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.startFailed).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(125);
    expect(result.error).toMatch(/container failed to start/i);
    expect(await containerExists(result.containerName)).toBe(false);
  }, 120_000);

  it.skipIf(!hasDocker)("reports a missing command as a normal failed run and removes the container", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["no-such-command-zalima"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.startFailed).toBe(false);
    expect(result.exitCode).toBe(127);
    expect(await containerExists(result.containerName)).toBe(false);
  }, 120_000);

  it("reports a missing docker CLI without throwing", async () => {
    const previous = process.env.DOCKER_BIN;
    process.env.DOCKER_BIN = "Z:\\zalima-no-such-folder\\docker.exe";
    try {
      const result = await runInContainer({ image: "alpine:3.20", timeoutMs: 5_000 });

      expect(result.ok).toBe(false);
      expect(result.startFailed).toBe(true);
      expect(result.exitCode).toBeNull();
      expect(result.error).toMatch(/could not run docker/i);
    } finally {
      if (previous === undefined) delete process.env.DOCKER_BIN;
      else process.env.DOCKER_BIN = previous;
    }
  });
});

describe("runInContainer resource limits (Week 3 Day 4)", () => {
  it.skipIf(!hasDocker)("applies memory, process, and CPU limits inside the container", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: [
        "sh",
        "-c",
        "cat /sys/fs/cgroup/memory.max; cat /sys/fs/cgroup/pids.max; cat /sys/fs/cgroup/cpu.max",
      ],
      limits: { memoryMb: 64, pidsLimit: 64, cpus: 0.5 },
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    const [memory, pids, cpu] = result.stdout.trim().split("\n");
    expect(memory).toBe(String(64 * 1024 * 1024));
    expect(pids).toBe("64");
    expect(cpu).toBe("50000 100000");
  }, 120_000);

  it.skipIf(!hasDocker)("has no network by default", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", "ls /sys/class/net"],
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout.trim()).toBe("lo");
  }, 120_000);

  it.skipIf(!hasDocker)("kills a job that uses more memory than its limit", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      command: ["sh", "-c", 'x=$(head -c 200000000 /dev/zero | tr "\\0" a); echo ${#x}'],
      limits: { memoryMb: 32 },
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(137);
    expect(await containerExists(result.containerName)).toBe(false);
  }, 120_000);

  it("rejects invalid limits without starting a container", async () => {
    const result = await runInContainer({
      image: "alpine:3.20",
      limits: { memoryMb: 1 },
    });

    expect(result.ok).toBe(false);
    expect(result.startFailed).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.error).toMatch(/invalid limits: memoryMb/);
  });
});
