import {
  DEFAULT_CONTAINER_TIMEOUT_MS,
  type ContainerLimits,
  type ExecutionErrorCode,
} from "../container/runInContainer.js";
import type { ExecuteResponse } from "../service/executionService.js";

/** Extra time the client waits beyond the job timeout, for the HTTP round trip. */
const DEFAULT_MARGIN_MS = 10_000;

/** Request body the workflow backend sends for one container step. */
export type RemoteRunRequest = {
  image: string;
  command?: string[];
  timeoutMs?: number;
  remove?: boolean;
  limits?: Partial<ContainerLimits>;
  /** Tenant that owns this run. Used for container labels and isolation. */
  tenantId?: string;
  /** Workflow execution id stamped on the container. */
  executionId?: string;
};

export type ExecuteClientOptions = {
  /** Replace fetch in tests. */
  fetch?: typeof fetch;
  /** Extra wait beyond the job timeout. Default 10 seconds. */
  marginMs?: number;
};

/** Step status in the team's workflow vocabulary. */
export type StepOutcome = {
  status: "COMPLETED" | "FAILED";
  /** OK when the command succeeded, TIMEOUT when the job was stopped, ERROR otherwise. */
  reason: "OK" | "TIMEOUT" | "ERROR";
  output: { stdout: string; exitCode: number | null; durationMs: number };
  error: string | null;
};

function isExecuteResponse(value: unknown): value is ExecuteResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.ok === "boolean" &&
    typeof v.timedOut === "boolean" &&
    typeof v.durationMs === "number" &&
    typeof v.errorCode === "string"
  );
}

function failure(
  started: number,
  error: string,
  timedOut = false,
  errorCode: ExecutionErrorCode = "SERVICE_ERROR",
): ExecuteResponse {
  return {
    ok: false,
    exitCode: null,
    stdout: "",
    stderr: "",
    timedOut,
    durationMs: Date.now() - started,
    errorCode: timedOut ? "TIMEOUT" : errorCode,
    error,
  };
}

/**
 * Week 3 Day 6: call the execution service (`POST /execute`) and always return the standard result.
 * Network errors, service errors, and client-side waiting limits become `ok: false`
 * results, so the workflow step never throws.
 */
export async function executeRemote(
  baseUrl: string,
  request: RemoteRunRequest,
  options: ExecuteClientOptions = {},
): Promise<ExecuteResponse> {
  const started = Date.now();
  const fetchImpl = options.fetch ?? fetch;
  const marginMs = options.marginMs ?? DEFAULT_MARGIN_MS;
  const jobTimeoutMs = request.timeoutMs ?? DEFAULT_CONTAINER_TIMEOUT_MS;
  const url = `${baseUrl.replace(/\/$/, "")}/execute`;

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(jobTimeoutMs + marginMs),
    });

    const body: unknown = await res.json().catch(() => null);
    if (res.status === 200 && isExecuteResponse(body)) {
      return body;
    }

    const serviceError =
      typeof body === "object" && body !== null && "error" in body
        ? String((body as { error: unknown }).error)
        : "unexpected response";
    return failure(started, `execution service returned ${res.status}: ${serviceError}`);
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const message = err instanceof Error ? err.message : String(err);
    if (name === "TimeoutError" || name === "AbortError") {
      return failure(started, `timed out waiting for execution service after ${jobTimeoutMs + marginMs}ms`, true);
    }
    return failure(started, `execution service unreachable: ${message}`);
  }
}

/** Maps a service result to a workflow step outcome (COMPLETED / FAILED with a reason). */
export function toStepOutcome(response: ExecuteResponse): StepOutcome {
  const reason: StepOutcome["reason"] =
    response.ok || response.errorCode === "OK"
      ? "OK"
      : response.timedOut || response.errorCode === "TIMEOUT"
        ? "TIMEOUT"
        : "ERROR";

  return {
    status: reason === "OK" ? "COMPLETED" : "FAILED",
    reason,
    output: {
      stdout: response.stdout,
      exitCode: response.exitCode,
      durationMs: response.durationMs,
    },
    error: response.error,
  };
}
