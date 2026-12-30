import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import {
  DEFAULT_LIMITS,
  checkIsolationId,
  checkLimits,
  type ContainerRunInput,
  type ContainerRunResult,
} from "./runInContainer.js";

const SERVICE_ACCOUNT_DIR = "/var/run/secrets/kubernetes.io/serviceaccount";
const MAX_LOG_BYTES = 100_000;
const MAX_MEMORY_MB = 512;
const MAX_CPUS = 2;
const MAX_TIMEOUT_MS = 5 * 60 * 1000;

type KubernetesPod = {
  metadata?: { name?: string };
  status?: {
    phase?: string;
    containerStatuses?: Array<{
      state?: { terminated?: { exitCode?: number; reason?: string; message?: string } };
    }>;
  };
};

type KubernetesJob = {
  status?: { succeeded?: number; failed?: number; conditions?: Array<{ reason?: string }> };
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function apiBaseUrl(): string {
  const host = process.env.KUBERNETES_SERVICE_HOST;
  const port = process.env.KUBERNETES_SERVICE_PORT_HTTPS ?? "443";
  if (!host) throw new Error("Kubernetes service host is unavailable");
  return `https://${host}:${port}`;
}

async function kubeRequest<T>(path: string, method: string, body?: unknown): Promise<T> {
  const [token, ca] = await Promise.all([
    readFile(`${SERVICE_ACCOUNT_DIR}/token`, "utf8"),
    readFile(`${SERVICE_ACCOUNT_DIR}/ca.crt`),
  ]);
  const base = new URL(apiBaseUrl());
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));

  return new Promise<T>((resolve, reject) => {
    const req = httpsRequest({
      hostname: base.hostname,
      port: base.port || 443,
      path,
      method,
      ca,
      headers: {
        authorization: `Bearer ${token.trim()}`,
        ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) {
          req.destroy(new Error("Kubernetes API response exceeded 1 MiB"));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if ((res.statusCode ?? 500) < 200 || (res.statusCode ?? 500) >= 300) {
          reject(new Error(`Kubernetes API returned HTTP ${res.statusCode}: ${text.slice(0, 400)}`));
          return;
        }
        if (!text) return resolve(undefined as T);
        try {
          resolve(JSON.parse(text) as T);
        } catch {
          resolve(text as T);
        }
      });
      res.on("error", reject);
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Kubernetes API request timed out")));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function dnsLabel(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "local";
}

function resultBase(jobName: string, tenantId: string, executionId: string) {
  return { containerName: jobName, tenantId, executionId };
}

async function deleteJob(namespace: string, jobName: string): Promise<void> {
  try {
    await kubeRequest(
      `/apis/batch/v1/namespaces/${encodeURIComponent(namespace)}/jobs/${encodeURIComponent(jobName)}?propagationPolicy=Foreground`,
      "DELETE",
      { apiVersion: "v1", kind: "DeleteOptions", propagationPolicy: "Foreground" },
    );
  } catch {
    // TTL cleanup is also enabled on the Job. A delete failure must not hide the run result.
  }
}

/** Runs one untrusted command as a short-lived Kubernetes Job. */
export async function runInKubernetes(input: ContainerRunInput): Promise<ContainerRunResult> {
  const startedAt = Date.now();
  const tenantId = input.tenantId ?? "local";
  const executionId = input.executionId ?? randomUUID().slice(0, 8);
  const namespace = process.env.KUBERNETES_JOB_NAMESPACE ?? "zaalima-sandbox-runs";
  const jobName = `zaalima-sandbox-${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const base = resultBase(jobName, tenantId, executionId);
  const timeoutMs = input.timeoutMs ?? 30_000;
  const limits = { ...DEFAULT_LIMITS, ...input.limits };

  const invalidId = checkIsolationId("tenantId", tenantId) || checkIsolationId("executionId", executionId);
  const invalidLimits = checkLimits(limits);
  if (invalidId || invalidLimits || !input.image.trim() || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS ||
      limits.network !== "none" || limits.memoryMb > MAX_MEMORY_MB || limits.cpus > MAX_CPUS) {
    const error = invalidId || invalidLimits ||
      (limits.network !== "none" ? 'Kubernetes sandbox requires network "none"' :
        limits.memoryMb > MAX_MEMORY_MB ? `memoryMb cannot exceed ${MAX_MEMORY_MB}` :
          limits.cpus > MAX_CPUS ? `cpus cannot exceed ${MAX_CPUS}` :
            !input.image.trim() ? "image is required" : `timeoutMs must be from 1 to ${MAX_TIMEOUT_MS}`);
    return {
      ok: false, exitCode: null, stdout: "", stderr: "", durationMs: Date.now() - startedAt,
      timedOut: false, startFailed: false, errorCode: invalidId ? "INVALID_ISOLATION" : "INVALID_LIMITS",
      ...base, error,
    };
  }

  const job = {
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: { name: jobName, labels: { app: "zaalima-sandbox-job", "zalima.managed": "true", "zalima.tenant": dnsLabel(tenantId), "zalima.execution": dnsLabel(executionId) } },
    spec: {
      backoffLimit: 0,
      activeDeadlineSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)),
      ttlSecondsAfterFinished: 60,
      template: {
        metadata: { labels: { app: "zaalima-sandbox-job", "zalima.managed": "true", "zalima.tenant": dnsLabel(tenantId), "zalima.execution": dnsLabel(executionId) } },
        spec: {
          restartPolicy: "Never",
          automountServiceAccountToken: false,
          securityContext: { runAsNonRoot: true, runAsUser: 65534, runAsGroup: 65534, fsGroup: 65534, seccompProfile: { type: "RuntimeDefault" } },
          containers: [{
            name: "runner",
            image: input.image,
            imagePullPolicy: "IfNotPresent",
            ...(input.command?.length ? { command: input.command } : {}),
            resources: {
              requests: { cpu: String(limits.cpus), memory: `${limits.memoryMb}Mi`, "ephemeral-storage": "64Mi" },
              limits: { cpu: String(limits.cpus), memory: `${limits.memoryMb}Mi`, "ephemeral-storage": "128Mi" },
            },
            securityContext: {
              allowPrivilegeEscalation: false,
              readOnlyRootFilesystem: true,
              capabilities: { drop: ["ALL"] },
            },
            volumeMounts: [{ name: "tmp", mountPath: "/tmp" }],
          }],
          volumes: [{ name: "tmp", emptyDir: { medium: "Memory", sizeLimit: "64Mi" } }],
        },
      },
    },
  };

  let created = false;
  try {
    await kubeRequest(`/apis/batch/v1/namespaces/${encodeURIComponent(namespace)}/jobs`, "POST", job);
    created = true;
    const deadline = Date.now() + timeoutMs + 12_000;
    let jobState: KubernetesJob = {};
    while (Date.now() < deadline) {
      jobState = await kubeRequest<KubernetesJob>(
        `/apis/batch/v1/namespaces/${encodeURIComponent(namespace)}/jobs/${encodeURIComponent(jobName)}`,
        "GET",
      );
      if ((jobState.status?.succeeded ?? 0) > 0 || (jobState.status?.failed ?? 0) > 0) break;
      await sleep(500);
    }

    const pods = await kubeRequest<{ items?: KubernetesPod[] }>(
      `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods?labelSelector=${encodeURIComponent(`job-name=${jobName}`)}`,
      "GET",
    );
    const pod = pods.items?.[0];
    let stdout = "";
    if (pod?.metadata?.name) {
      try {
        stdout = await kubeRequest<string>(
          `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod.metadata.name)}/log?container=runner&limitBytes=${MAX_LOG_BYTES}`,
          "GET",
        );
      } catch {
        stdout = "";
      }
    }
    const terminated = pod?.status?.containerStatuses?.[0]?.state?.terminated;
    const finished = (jobState.status?.succeeded ?? 0) > 0 || (jobState.status?.failed ?? 0) > 0;
    const timedOut = !finished || jobState.status?.conditions?.some((condition) => condition.reason === "DeadlineExceeded") === true;
    const exitCode = timedOut ? null : terminated?.exitCode ?? ((jobState.status?.succeeded ?? 0) > 0 ? 0 : 1);
    const ok = exitCode === 0 && !timedOut;
    return {
      ok, exitCode, stdout: String(stdout).slice(0, MAX_LOG_BYTES), stderr: terminated?.message ?? "",
      durationMs: Date.now() - startedAt, timedOut, startFailed: false,
      errorCode: ok ? "OK" : timedOut ? "TIMEOUT" : "COMMAND_FAILED",
      ...base, ...(ok ? {} : { error: timedOut ? `timed out after ${timeoutMs}ms` : `command exited with code ${exitCode}` }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false, exitCode: null, stdout: "", stderr: message, durationMs: Date.now() - startedAt,
      timedOut: false, startFailed: true, errorCode: "START_FAILED", ...base,
      error: `Kubernetes sandbox job could not run: ${message}`,
    };
  } finally {
    if (created) await deleteJob(namespace, jobName);
  }
}
