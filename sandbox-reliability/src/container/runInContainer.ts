import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

/** Default max time for one container run (includes image pull). */
export const DEFAULT_CONTAINER_TIMEOUT_MS = 30_000;

/** Time allowed for small helper calls such as `docker rm -f`. */
const HELPER_TIMEOUT_MS = 15_000;

export type ContainerRunInput = {
  /** Image name, e.g. "hello-world" or "alpine:3.20" */
  image: string;
  /** Command and args inside the container. Empty = image default command. */
  command?: string[];
  /** Auto-remove container after exit. Default true. */
  remove?: boolean;
  /** Extra docker run args (limits are added on Day 4). */
  dockerArgs?: string[];
  /** Max time for the whole run. Default 30 seconds. */
  timeoutMs?: number;
};

export type ContainerRunResult = {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  /** True when the run was stopped because it took longer than timeoutMs. */
  timedOut: boolean;
  /** Name given to the container, so callers can check cleanup. */
  containerName: string;
  error?: string;
};

const WINDOWS_DOCKER_CANDIDATES = [
  process.env.DOCKER_BIN,
  "docker",
  `${process.env.LOCALAPPDATA}\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`,
  `${process.env.ProgramFiles}\\Docker\\Docker\\resources\\bin\\docker.exe`,
].filter((value): value is string => Boolean(value));

/** Resolves the docker CLI path on this machine. */
export function resolveDockerBin(): string {
  for (const candidate of WINDOWS_DOCKER_CANDIDATES) {
    if (candidate === "docker") return candidate;
    if (existsSync(candidate)) return candidate;
  }
  return "docker";
}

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
 * Week 3 Day 1–2: run one command inside a Docker container with a time limit.
 * If the time limit is hit, the docker client is stopped and the container is force-removed.
 */
export async function runInContainer(
  input: ContainerRunInput,
): Promise<ContainerRunResult> {
  const start = Date.now();
  const timeoutMs = input.timeoutMs ?? DEFAULT_CONTAINER_TIMEOUT_MS;
  const containerName = `zalima-${randomUUID().slice(0, 8)}`;
  const remove = input.remove !== false;

  const args = ["run", "--name", containerName];
  if (remove) args.push("--rm");
  if (input.dockerArgs?.length) args.push(...input.dockerArgs);
  args.push(input.image);
  if (input.command?.length) args.push(...input.command);

  const buffers: Buffers = { stdout: "", stderr: "" };
  let timer: NodeJS.Timeout | undefined;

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
      await forceRemove(containerName);
      return {
        ok: false,
        exitCode: null,
        stdout: buffers.stdout,
        stderr: buffers.stderr,
        durationMs: Date.now() - start,
        timedOut: true,
        containerName,
        error: `timed out after ${timeoutMs}ms`,
      };
    }

    const ok = outcome.exitCode === 0;
    return {
      ok,
      exitCode: outcome.exitCode,
      stdout: buffers.stdout,
      stderr: buffers.stderr,
      durationMs: Date.now() - start,
      timedOut: false,
      containerName,
      error: ok ? undefined : buffers.stderr.trim() || `exit code ${outcome.exitCode}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      exitCode: null,
      stdout: buffers.stdout,
      stderr: message,
      durationMs: Date.now() - start,
      timedOut: false,
      containerName,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
