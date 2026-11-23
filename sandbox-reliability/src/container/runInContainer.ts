import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

export type ContainerRunInput = {
  /** Image name, e.g. "hello-world" or "alpine:3.20" */
  image: string;
  /** Command and args inside the container. Empty = image default command. */
  command?: string[];
  /** Auto-remove container after exit. Default true. */
  remove?: boolean;
  /** Extra docker run args (Day 2+ will use these for timeout/limits). */
  dockerArgs?: string[];
};

export type ContainerRunResult = {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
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

export async function dockerAvailable(): Promise<boolean> {
  try {
    const result = await runDocker(["version", "--format", "{{.Server.Version}}"]);
    return result.exitCode === 0 && result.stdout.trim().length > 0;
  } catch {
    return false;
  }
}

function runDocker(
  args: string[],
  options: { timeoutMs?: number } = {},
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  const bin = resolveDockerBin();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill();
            if (!settled) {
              settled = true;
              reject(new Error(`docker timed out after ${options.timeoutMs}ms`));
            }
          }, options.timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on("close", (exitCode) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ exitCode, stdout, stderr });
      }
    });
  });
}

/**
 * Week 3 Day 1: run one command inside a Docker container.
 * Example: alpine + ["echo", "hello"]
 */
export async function runInContainer(
  input: ContainerRunInput,
): Promise<ContainerRunResult> {
  const start = Date.now();
  const remove = input.remove !== false;
  const args = ["run"];
  if (remove) args.push("--rm");
  if (input.dockerArgs?.length) args.push(...input.dockerArgs);
  args.push(input.image);
  if (input.command?.length) args.push(...input.command);

  try {
    const result = await runDocker(args);
    const ok = result.exitCode === 0;
    return {
      ok,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: Date.now() - start,
      error: ok ? undefined : result.stderr.trim() || `exit code ${result.exitCode}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: message,
      durationMs: Date.now() - start,
      error: message,
    };
  }
}
