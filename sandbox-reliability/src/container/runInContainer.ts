import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

/** Default max time for one container run (includes image pull). */
export const DEFAULT_CONTAINER_TIMEOUT_MS = 30_000;

/** Time allowed for small helper calls such as `docker rm -f`. */
const HELPER_TIMEOUT_MS = 15_000;

/**
 * Exit code Docker uses when `docker run` itself fails (bad image, daemon down).
 * A container command that exits 125 on its own looks the same, so treat 125 as a start failure.
 */
const DOCKER_RUN_FAILED_EXIT_CODE = 125;

/** Resource limits applied to every container run. Each field is optional; defaults are below. */
export type ContainerLimits = {
  /** Max memory in MB. Default 256. */
  memoryMb?: number;
  /** CPU share, e.g. 0.5 = half a core. Default 1. */
  cpus?: number;
  /** Max number of processes/threads inside the container. Default 128. */
  pidsLimit?: number;
  /** Docker network mode. "none" = no network access. Default "none". */
  network?: "none" | "bridge";
};

/** Safe defaults: small memory, one CPU, few processes, and no network. */
export const DEFAULT_LIMITS: Required<ContainerLimits> = {
  memoryMb: 256,
  cpus: 1,
  pidsLimit: 128,
  network: "none",
};

export type ContainerRunInput = {
  /** Image name, e.g. "hello-world" or "alpine:3.20" */
  image: string;
  /** Command and args inside the container. Empty = image default command. */
  command?: string[];
  /** Auto-remove container after exit. Default true. */
  remove?: boolean;
  /** Extra docker run args, added after the limits. */
  dockerArgs?: string[];
  /** Max time for the whole run. Default 30 seconds. */
  timeoutMs?: number;
  /** CPU, memory, process, and network limits. Missing fields use DEFAULT_LIMITS. */
  limits?: ContainerLimits;
};

export type ContainerRunResult = {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  /** True when the run was stopped because it took longer than timeoutMs. */
  timedOut: boolean;
  /** True when Docker could not start the container (bad image, Docker not running, CLI missing). */
  startFailed: boolean;
  /** Name given to the container, so callers can check cleanup. */
  containerName: string;
  error?: string;
};

/**
 * Finds the docker CLI. DOCKER_BIN wins if set (even if the file is missing,
 * so the run fails with a clear error). Then the Docker Desktop install folders, then PATH.
 */
export function resolveDockerBin(): string {
  if (process.env.DOCKER_BIN) return process.env.DOCKER_BIN;

  const installPaths = [
    `${process.env.LOCALAPPDATA}\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`,
    `${process.env.ProgramFiles}\\Docker\\Docker\\resources\\bin\\docker.exe`,
  ];
  for (const path of installPaths) {
    if (existsSync(path)) return path;
  }
  return "docker";
}

/** Returns a problem description, or null when the limits are usable. */
export function checkLimits(limits: Required<ContainerLimits>): string | null {
  if (!Number.isInteger(limits.memoryMb) || limits.memoryMb < 6) {
    return "memoryMb must be a whole number of at least 6";
  }
  if (!(limits.cpus > 0)) {
    return "cpus must be greater than 0";
  }
  if (!Number.isInteger(limits.pidsLimit) || limits.pidsLimit < 2) {
    return "pidsLimit must be a whole number of at least 2";
  }
  if (limits.network !== "none" && limits.network !== "bridge") {
    return 'network must be "none" or "bridge"';
  }
  return null;
}

/** Turns limits into docker run flags. */
export function limitArgs(limits: Required<ContainerLimits>): string[] {
  return [
    "--memory",
    `${limits.memoryMb}m`,
    // Same value as memory = no extra swap, so the memory limit is the real limit.
    "--memory-swap",
    `${limits.memoryMb}m`,
    "--cpus",
    String(limits.cpus),
    "--pids-limit",
    String(limits.pidsLimit),
    "--network",
    limits.network,
  ];
}

/**
 * Security flags applied to every run (Week 3 Day 1 of the security week).
 * - no Linux capabilities (cap-drop ALL)
 * - no way to gain privileges later (no-new-privileges)
 * - read-only root filesystem, with a small writable /tmp that cannot run programs
 * - runs as "nobody" (uid/gid 65534), not root
 */
export const SECURITY_ARGS: readonly string[] = [
  "--cap-drop",
  "ALL",
  "--security-opt",
  "no-new-privileges",
  "--read-only",
  "--tmpfs",
  "/tmp:rw,noexec,nosuid,size=64m",
  "--user",
  "65534:65534",
];

type Buffers = { stdout: string; stderr: string };

function spawnDocker(args: string[]): ChildProcess {
  return spawn(resolveDockerBin(), args, { windowsHide: true });
}

/** Collects output into `buffers` and resolves with the exit code when the process closes. */
function collect(child: ChildProcess, buffers: Buffers): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.stdout?.on("data", (chunk) => {
      buffers.stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      buffers.stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (exitCode) => resolve(exitCode));
  });
}

/** Runs a short docker command and fails if it takes too long. */
async function runDockerOnce(
  args: string[],
  timeoutMs: number,
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  const buffers: Buffers = { stdout: "", stderr: "" };
  const child = spawnDocker(args);
  const done = collect(child, buffers);
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      child.kill();
      reject(new Error(`docker ${args[0]} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    const exitCode = await Promise.race([done, timedOut]);
    return { exitCode, ...buffers };
  } finally {
    clearTimeout(timer);
  }
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    const result = await runDockerOnce(
      ["version", "--format", "{{.Server.Version}}"],
      HELPER_TIMEOUT_MS,
    );
    return result.exitCode === 0 && result.stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/** True if a container with this exact name still exists (running or stopped). */
export async function containerExists(name: string): Promise<boolean> {
  const result = await runDockerOnce(
    ["ps", "-a", "-q", "--filter", `name=^${name}$`],
    HELPER_TIMEOUT_MS,
  );
  return result.stdout.trim().length > 0;
}

/** Force-removes a container. Ignores errors, for example when it is already gone. */
async function forceRemove(name: string): Promise<void> {
  try {
    await runDockerOnce(["rm", "-f", name], HELPER_TIMEOUT_MS);
  } catch {
    // Already removed or Docker unavailable. Nothing more to do.
  }
}

/**
 * Week 3 Day 1–3: run one command inside a Docker container.
 * - Time limit: if hit, the docker client is stopped and the container is force-removed.
 * - Start failure: a bad image or missing Docker returns `startFailed: true` instead of throwing.
 * - Cleanup: every failed run force-removes its container, so nothing is left running.
 */
export async function runInContainer(
  input: ContainerRunInput,
): Promise<ContainerRunResult> {
  const start = Date.now();
  const timeoutMs = input.timeoutMs ?? DEFAULT_CONTAINER_TIMEOUT_MS;
  const containerName = `zalima-${randomUUID().slice(0, 8)}`;
  const remove = input.remove !== false;
  const limits: Required<ContainerLimits> = {
    memoryMb: input.limits?.memoryMb ?? DEFAULT_LIMITS.memoryMb,
    cpus: input.limits?.cpus ?? DEFAULT_LIMITS.cpus,
    pidsLimit: input.limits?.pidsLimit ?? DEFAULT_LIMITS.pidsLimit,
    network: input.limits?.network ?? DEFAULT_LIMITS.network,
  };

  const limitProblem = checkLimits(limits);
  if (limitProblem) {
    // Nothing was started, so there is nothing to clean up.
    return {
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      durationMs: Date.now() - start,
      timedOut: false,
      startFailed: false,
      containerName,
      error: `invalid limits: ${limitProblem}`,
    };
  }

  const args = ["run", "--name", containerName];
  if (remove) args.push("--rm");
  args.push(...limitArgs(limits));
  args.push(...SECURITY_ARGS);
  if (input.dockerArgs?.length) args.push(...input.dockerArgs);
  args.push(input.image);
  if (input.command?.length) args.push(...input.command);

  const buffers: Buffers = { stdout: "", stderr: "" };
  let timer: NodeJS.Timeout | undefined;
  let result: ContainerRunResult;

  try {
    const child = spawnDocker(args);
    const done = collect(child, buffers);
    // If the timeout wins, this later rejection must not crash the process.
    done.catch(() => {});

    const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
    });
    const finished = done.then((exitCode) => ({ kind: "exit" as const, exitCode }));

    const outcome = await Promise.race([finished, timeout]);

    if (outcome.kind === "timeout") {
      child.kill();
      result = {
        ok: false,
        exitCode: null,
        stdout: buffers.stdout,
        stderr: buffers.stderr,
        durationMs: Date.now() - start,
        timedOut: true,
        startFailed: false,
        containerName,
        error: `timed out after ${timeoutMs}ms`,
      };
    } else {
      const { exitCode } = outcome;
      const ok = exitCode === 0;
      const startFailed = exitCode === DOCKER_RUN_FAILED_EXIT_CODE;
      const detail = buffers.stderr.trim() || `exit code ${exitCode}`;
      result = {
        ok,
        exitCode,
        stdout: buffers.stdout,
        stderr: buffers.stderr,
        durationMs: Date.now() - start,
        timedOut: false,
        startFailed,
        containerName,
        error: ok ? undefined : startFailed ? `container failed to start: ${detail}` : detail,
      };
    }
  } catch (err) {
    // The docker CLI could not be started at all (for example, not installed).
    const message = err instanceof Error ? err.message : String(err);
    result = {
      ok: false,
      exitCode: null,
      stdout: buffers.stdout,
      stderr: message,
      durationMs: Date.now() - start,
      timedOut: false,
      startFailed: true,
      containerName,
      error: `could not run docker: ${message}`,
    };
  } finally {
    clearTimeout(timer);
  }

  // --rm does not run when docker never started the container, or when we stopped it.
  // So every failed run is force-removed here. A successful run is already removed by --rm
  // (or kept on purpose when remove: false).
  if (!result.ok) {
    await forceRemove(containerName);
  }
  return result;
}
