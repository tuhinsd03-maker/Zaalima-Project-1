import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

/** Default max time for one container run (includes image pull). */
export const DEFAULT_CONTAINER_TIMEOUT_MS = 30_000;

/** Time allowed for small helper calls such as `docker rm -f`. */
const HELPER_TIMEOUT_MS = 30_000;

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

/** Max length for tenantId / executionId (Docker label-safe). */
export const MAX_ISOLATION_ID_LENGTH = 64;

/** Characters allowed in tenantId and executionId. */
const ISOLATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Docker label keys used for tenant isolation. */
export const LABEL_MANAGED = "zalima.managed";
export const LABEL_TENANT = "zalima.tenant";
export const LABEL_EXECUTION = "zalima.execution";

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
  /**
   * Tenant that owns this run. Used for labels and tenant-scoped cleanup.
   * Default "local" when omitted. Must match Isolation ID rules.
   */
  tenantId?: string;
  /**
   * Workflow execution id. Used for labels. Default is a short random id.
   * Must match Isolation ID rules.
   */
  executionId?: string;
};

/**
 * Clear error codes for one run (Security week Day 3).
 * SERVICE_ERROR is reserved for the HTTP client layer, not for this runner.
 */
export type ExecutionErrorCode =
  | "OK"
  | "TIMEOUT"
  | "START_FAILED"
  | "COMMAND_FAILED"
  | "INVALID_LIMITS"
  | "INVALID_ISOLATION"
  | "SERVICE_ERROR";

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
  /** Stable code for the workflow side. */
  errorCode: ExecutionErrorCode;
  /** Name given to the container, so callers can check cleanup. */
  containerName: string;
  /** Tenant that owned this run. */
  tenantId: string;
  /** Execution id stamped on the container. */
  executionId: string;
  error?: string;
};

/** Returns null when the id is usable, or a short problem description. */
export function checkIsolationId(kind: "tenantId" | "executionId", value: string): string | null {
  if (value.length < 1 || value.length > MAX_ISOLATION_ID_LENGTH) {
    return `${kind} must be 1 to ${MAX_ISOLATION_ID_LENGTH} characters`;
  }
  if (!ISOLATION_ID_PATTERN.test(value)) {
    return `${kind} may only use letters, digits, '.', '_' and '-'`;
  }
  return null;
}

/** Docker label args for one run. */
export function isolationLabelArgs(tenantId: string, executionId: string): string[] {
  return [
    "--label",
    `${LABEL_MANAGED}=true`,
    "--label",
    `${LABEL_TENANT}=${tenantId}`,
    "--label",
    `${LABEL_EXECUTION}=${executionId}`,
  ];
}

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
  try {
    const result = await runDockerOnce(
      ["ps", "-a", "-q", "--filter", `name=^${name}$`],
      HELPER_TIMEOUT_MS,
    );
    return result.stdout.trim().length > 0;
  } catch {
    // Docker busy: assume it may still exist so callers retry cleanup.
    return true;
  }
}

/** Force-removes a container. Retries once. Ignores errors when it is already gone. */
async function forceRemove(name: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await runDockerOnce(["rm", "-f", name], HELPER_TIMEOUT_MS);
      return;
    } catch {
      // Docker busy or already gone. Try once more, then give up.
    }
  }
}

function parseNameList(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Lists containers that belong to one tenant (running or stopped).
 * Only containers with our managed label and that tenant label are returned.
 * Returns [] if Docker is busy or unavailable.
 */
export async function listContainersForTenant(tenantId: string): Promise<string[]> {
  const problem = checkIsolationId("tenantId", tenantId);
  if (problem) return [];

  try {
    const result = await runDockerOnce(
      [
        "ps",
        "-a",
        "--filter",
        `label=${LABEL_MANAGED}=true`,
        "--filter",
        `label=${LABEL_TENANT}=${tenantId}`,
        "--format",
        "{{.Names}}",
      ],
      HELPER_TIMEOUT_MS,
    );
    return parseNameList(result.stdout);
  } catch {
    return [];
  }
}

/**
 * Force-removes every container for one tenant.
 * Never touches containers that belong to a different tenant.
 */
export async function cleanupTenantContainers(tenantId: string): Promise<{ removed: string[] }> {
  const problem = checkIsolationId("tenantId", tenantId);
  if (problem) {
    return { removed: [] };
  }

  const names = await listContainersForTenant(tenantId);
  for (const name of names) {
    await forceRemove(name);
  }
  return { removed: names };
}

/**
 * Lists every container created by our runner (any tenant).
 * Used by the startup sweep to find leftovers after a crash.
 * Returns [] if Docker is busy or unavailable.
 */
export async function listManagedContainers(): Promise<string[]> {
  try {
    const result = await runDockerOnce(
      [
        "ps",
        "-a",
        "--filter",
        `label=${LABEL_MANAGED}=true`,
        "--format",
        "{{.Names}}",
      ],
      HELPER_TIMEOUT_MS,
    );
    return parseNameList(result.stdout);
  } catch {
    return [];
  }
}

/**
 * Startup sweep: force-remove every leftover managed container.
 * Call this when the execution service starts, so a previous crash does not leave jobs running.
 */
export async function sweepLeftoverContainers(): Promise<{ removed: string[] }> {
  const names = await listManagedContainers();
  for (const name of names) {
    await forceRemove(name);
  }
  return { removed: names };
}

/**
 * Runs several jobs at the same time and returns one result per input, in the same order.
 */
export async function runManyInParallel(
  inputs: ContainerRunInput[],
): Promise<ContainerRunResult[]> {
  return Promise.all(inputs.map((input) => runInContainer(input)));
}

/**
 * Run one command inside a Docker container with limits, security, and tenant isolation.
 * - Time limit: if hit, the docker client is stopped and the container is force-removed.
 * - Start failure: a bad image or missing Docker returns `startFailed: true` instead of throwing.
 * - Cleanup: every failed run force-removes its container, so nothing is left running.
 * - Isolation: each run is labeled with tenantId and executionId for tenant-scoped list/cleanup.
 * - errorCode: stable code for the workflow side (TIMEOUT, START_FAILED, ...).
 */
export async function runInContainer(
  input: ContainerRunInput,
): Promise<ContainerRunResult> {
  const start = Date.now();
  const timeoutMs = input.timeoutMs ?? DEFAULT_CONTAINER_TIMEOUT_MS;
  const tenantId = input.tenantId ?? "local";
  const executionId = input.executionId ?? randomUUID().slice(0, 8);
  // Name includes a short tenant tag so operators can spot ownership in `docker ps`.
  const containerName = `zalima-${tenantId.slice(0, 12)}-${randomUUID().slice(0, 8)}`;
  const remove = input.remove !== false;

  const baseResult = {
    containerName,
    tenantId,
    executionId,
  };

  const tenantProblem = checkIsolationId("tenantId", tenantId);
  if (tenantProblem) {
    return {
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      durationMs: Date.now() - start,
      timedOut: false,
      startFailed: false,
      errorCode: "INVALID_ISOLATION",
      ...baseResult,
      error: `invalid isolation: ${tenantProblem}`,
    };
  }
  const executionProblem = checkIsolationId("executionId", executionId);
  if (executionProblem) {
    return {
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      durationMs: Date.now() - start,
      timedOut: false,
      startFailed: false,
      errorCode: "INVALID_ISOLATION",
      ...baseResult,
      error: `invalid isolation: ${executionProblem}`,
    };
  }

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
      errorCode: "INVALID_LIMITS",
      ...baseResult,
      error: `invalid limits: ${limitProblem}`,
    };
  }

  const args = ["run", "--name", containerName];
  if (remove) args.push("--rm");
  args.push(...limitArgs(limits));
  args.push(...SECURITY_ARGS);
  args.push(...isolationLabelArgs(tenantId, executionId));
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
        errorCode: "TIMEOUT",
        ...baseResult,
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
        errorCode: ok ? "OK" : startFailed ? "START_FAILED" : "COMMAND_FAILED",
        ...baseResult,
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
      errorCode: "START_FAILED",
      ...baseResult,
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
    if (await containerExists(containerName)) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await forceRemove(containerName);
    }
  }
  return result;
}
