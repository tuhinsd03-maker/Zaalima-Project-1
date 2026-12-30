import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import {
  DEFAULT_CONTAINER_TIMEOUT_MS,
  DEFAULT_LIMITS,
  checkIsolationId,
  checkLimits,
  runInContainer,
  type ContainerLimits,
  type ContainerRunInput,
  type ContainerRunResult,
  type ExecutionErrorCode,
} from "../container/runInContainer.js";
import { runInKubernetes } from "../container/runInKubernetes.js";

/** Largest request body we accept. Stops very large uploads. */
export const MAX_BODY_BYTES = 64 * 1024;

/** Longest time a caller may ask for. Protects the host from very long jobs. */
export const MAX_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_ACTIVE_RUNS = 4;
let activeRuns = 0;

/** Standard result JSON returned by POST /execute. */
export type ExecuteResponse = {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  /** Stable code: OK, TIMEOUT, START_FAILED, COMMAND_FAILED, INVALID_LIMITS, ... */
  errorCode: ExecutionErrorCode;
  error: string | null;
};

export type ParseResult =
  | { ok: true; value: ContainerRunInput }
  | { ok: false; error: string };

const ALLOWED_FIELDS = new Set([
  "image",
  "command",
  "timeoutMs",
  "remove",
  "limits",
  "tenantId",
  "executionId",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks the JSON body of POST /execute.
 * Callers cannot pass `dockerArgs`, because that would let them add risky Docker flags.
 */
export function parseExecuteRequest(raw: unknown): ParseResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "body must be a JSON object" };
  }

  for (const key of Object.keys(raw)) {
    if (key === "dockerArgs") {
      return { ok: false, error: "dockerArgs is not allowed in requests" };
    }
    if (!ALLOWED_FIELDS.has(key)) {
      return { ok: false, error: `unknown field: ${key}` };
    }
  }

  const { image, command, timeoutMs, remove, limits, tenantId, executionId } = raw;

  if (typeof image !== "string" || image.trim().length === 0) {
    return { ok: false, error: "image must be a non-empty string" };
  }

  if (command !== undefined) {
    if (!Array.isArray(command) || command.length > 32 || !command.every((c) => typeof c === "string")) {
      return { ok: false, error: "command must be an array of up to 32 strings" };
    }
  }

  let effectiveTimeout = DEFAULT_CONTAINER_TIMEOUT_MS;
  if (timeoutMs !== undefined) {
    if (!Number.isInteger(timeoutMs) || (timeoutMs as number) < 1 || (timeoutMs as number) > MAX_TIMEOUT_MS) {
      return { ok: false, error: `timeoutMs must be a whole number from 1 to ${MAX_TIMEOUT_MS}` };
    }
    effectiveTimeout = timeoutMs as number;
  }

  if (remove !== undefined && typeof remove !== "boolean") {
    return { ok: false, error: "remove must be true or false" };
  }

  let effectiveTenantId: string | undefined;
  if (tenantId !== undefined) {
    if (typeof tenantId !== "string") {
      return { ok: false, error: "tenantId must be a string" };
    }
    const tenantProblem = checkIsolationId("tenantId", tenantId);
    if (tenantProblem) return { ok: false, error: tenantProblem };
    effectiveTenantId = tenantId;
  }

  let effectiveExecutionId: string | undefined;
  if (executionId !== undefined) {
    if (typeof executionId !== "string") {
      return { ok: false, error: "executionId must be a string" };
    }
    const executionProblem = checkIsolationId("executionId", executionId);
    if (executionProblem) return { ok: false, error: executionProblem };
    effectiveExecutionId = executionId;
  }

  let merged: Required<ContainerLimits> = { ...DEFAULT_LIMITS };
  if (limits !== undefined) {
    if (!isPlainObject(limits)) {
      return { ok: false, error: "limits must be an object" };
    }
    for (const key of Object.keys(limits)) {
      if (!(key in DEFAULT_LIMITS)) {
        return { ok: false, error: `unknown limit: ${key}` };
      }
    }
    merged = { ...DEFAULT_LIMITS, ...(limits as Partial<ContainerLimits>) };
  }
  const limitProblem = checkLimits(merged);
  if (limitProblem) {
    return { ok: false, error: `invalid limits: ${limitProblem}` };
  }

  return {
    ok: true,
    value: {
      image,
      command: command as string[] | undefined,
      timeoutMs: effectiveTimeout,
      remove: remove as boolean | undefined,
      limits: merged,
      tenantId: effectiveTenantId,
      executionId: effectiveExecutionId,
    },
  };
}

/** Converts an internal run result to the standard response shape. */
export function toExecuteResponse(result: ContainerRunResult): ExecuteResponse {
  return {
    ok: result.ok,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    timedOut: result.timedOut,
    durationMs: result.durationMs,
    errorCode: result.errorCode,
    error: result.error ?? null,
  };
}

class BodyTooLargeError extends Error {}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLargeError("request body is too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = (req.url ?? "").split("?")[0];

  if (path === "/health") {
    if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
    return sendJson(res, 200, { status: "ok" });
  }

  const expectedToken = process.env.SANDBOX_INTERNAL_TOKEN;
  const suppliedToken = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : "";
  if (!expectedToken || suppliedToken.length !== expectedToken.length ||
      !timingSafeEqual(Buffer.from(suppliedToken), Buffer.from(expectedToken))) {
    return sendJson(res, 401, { error: "unauthorized" });
  }

  if (path !== "/execute") {
    return sendJson(res, 404, { error: "not found" });
  }
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "use POST" });
  }
  if (activeRuns >= MAX_ACTIVE_RUNS) {
    return sendJson(res, 503, { error: "sandbox capacity reached" });
  }

  let text: string;
  try {
    text = await readBody(req);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      res.setHeader("connection", "close");
      return sendJson(res, 413, { error: err.message });
    }
    return sendJson(res, 400, { error: "could not read body" });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return sendJson(res, 400, { error: "body is not valid JSON" });
  }

  const parsed = parseExecuteRequest(raw);
  if (!parsed.ok) {
    return sendJson(res, 400, { error: parsed.error });
  }

  activeRuns++;
  try {
    const result = process.env.SANDBOX_RUNTIME === "kubernetes"
      ? await runInKubernetes(parsed.value)
      : await runInContainer(parsed.value);
    return sendJson(res, 200, toExecuteResponse(result));
  } finally {
    activeRuns--;
  }
}

/** Creates the HTTP server. Call `.listen(...)` on it to start. */
export function createExecutionServer(): Server {
  return createServer((req, res) => {
    handleRequest(req, res).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: message });
      } else {
        res.end();
      }
    });
  });
}
