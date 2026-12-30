# zalima-main

Project 1: Distributed Workflow & Saga Orchestration Engine.
This folder holds the **Runtime Sandbox & Reliability** module.

## Scope
| Piece | Status |
|---|---|
| Isolated runtime sandbox (`isolated-vm`) | Day 1 done |
| Sandbox security tests + safe `log()` | Day 2 done |
| Configurable retry policies | Day 3 done |
| Dead-letter queue (DLQ) | Day 4 done |
| Failure-recovery tests and docs | Day 5 done |
| Saga happy path (multi-step run) | Week 2 Day 1 done |
| Compensation actions | Week 2 Day 2 done |
| Failure + rollback | Week 2 Day 3 done |
| Events + DLQ link | Week 2 Day 4 done |
| Saga tests + docs | Week 2 Day 5 done |
| Container runner basics | Week 3 Day 1 done |
| Timeout handling | Week 3 Day 2 done |
| Cleanup + startup failures | Week 3 Day 3 done |
| Resource limits | Week 3 Day 4 done |
| Execution microservice | Week 3 Day 5 done |
| Backend integrate + full tests | Week 3 Day 6 done (client module; Kubernetes backend wiring included in this repository) |
| Container security defaults | Security week Day 1 done |
| Tenant / execution isolation | Security week Day 2 done |
| Parallel runs + error codes | Security week Day 3 done |
| Backend wire-up | Security week Day 4 done (container workflow node calls the internal execution service) |
| Final reliability pass | Security week Day 5 done |

## Why a sandbox
Users write their own transformation scripts inside workflow nodes.
Running them in the main Node process would let them read secrets,
crash the server, or loop forever. Each script runs in its own V8 isolate
with a time limit, a memory limit and an output limit, and has no access
to `process`, `require`, the file system or the network.

## Usage
```ts
import { runUserScript } from "./src/sandbox/runUserScript.js";

const r = await runUserScript("return { n: input.n * 2 };", { n: 21 });
// { ok: true, result: { n: 42 }, durationMs: ... }
```

## Why retry
A welcome-email API can fail for a few seconds and then recover.
`executeWithRetry` tries again only for transient errors (429, 5xx, network),
waiting longer each time (exponential backoff with jitter).
A 400 or 404 fails once, because repeating it will not help.

## Why a dead-letter queue
After the last retry, the failed job is saved with its payload, error, and attempt count.
It is not dropped. An admin can replay it or discard it.
Adding it records a `step.dead` event, which tells the saga to undo earlier steps.
The full behavior is written in `docs/failure-recovery.md`.

## Why a saga (Week 2)
A saga runs several steps in order, for example:
create account → send welcome email → assign department.
Day 1 covers the happy path and step status.
Day 2 adds a `compensate` (undo) for each step, run newest first:
remove department → cancel email → delete account.
Day 3 runs that undo automatically when a later step fails
(for example the assign-department webhook), and the saga status becomes `ROLLED_BACK`.
Day 4 emits the shared workflow events and writes a DLQ letter on failure.
Day 5 verifies success, rollback, and compensation-failure cases.
See `docs/saga-compensation.md`.

## Why containers (Week 3)
Week 1–2 used `isolated-vm` for small JS transforms.
Week 3 runs untrusted work inside Docker containers.
Day 1: start a container, run a command, return stdout / stderr / exit code.

```ts
import { runInContainer } from "./src/container/runInContainer.js";

const r = await runInContainer({
  image: "alpine:3.20",
  command: ["echo", "hello"],
});
// { ok: true, exitCode: 0, stdout: "hello\\n", ... }
```

Day 2 adds a time limit (`timeoutMs`, default 30 s). If a run takes too long,
the runner stops it, force-removes the container, and returns `timedOut: true`.
The limit includes the image pull, so the first run of a new image may need a bigger value.

Day 3 adds cleanup and start-failure handling:
- `startFailed: true` means Docker could not start the container (bad image name, Docker not running, or the docker CLI is missing). The runner returns a result instead of throwing.
- `startFailed: false` with `ok: false` means the run finished with an error exit code. Example: a missing command gives exit code 127, and `startFailed` stays `false`.
- Every failed run force-removes its container, because `--rm` does not run when a container never started or was stopped.
- `DOCKER_BIN` overrides the docker CLI path.

Day 4 adds resource limits. Every run gets safe defaults, and you can change any of them with `limits`:

| Limit | Default | Docker flag |
|---|---|---|
| `memoryMb` | 256 | `--memory` (swap is turned off by setting `--memory-swap` to the same value) |
| `cpus` | 1 | `--cpus` |
| `pidsLimit` | 128 | `--pids-limit` |
| `network` | `"none"` (no network) | `--network` |

```ts
const r = await runInContainer({
  image: "alpine:3.20",
  command: ["sh", "-c", "..."],
  limits: { memoryMb: 64, cpus: 0.5 },
});
```

- A job that uses more memory than its limit is killed by Docker. The result has `exitCode: 137`.
- Bad limit values (for example `memoryMb: 1`) return `invalid limits` and do not start a container.
- The default network is `none`, so a job cannot call out to the internet unless you set `network: "bridge"`.

Day 5 wraps the runner in an HTTP service (`src/service/executionService.ts`, Node built-in `http`, no new dependencies).

Start it:
```
npm run serve            # listens on http://127.0.0.1:4000 (set PORT / HOST to change)
```

Call it:
```
curl -X POST http://127.0.0.1:4000/execute -H "content-type: application/json" \
  -d '{"image":"alpine:3.20","command":["echo","hello"],"timeoutMs":10000,"limits":{"memoryMb":64}}'
```

Response (always the same shape):
```json
{ "ok": true, "exitCode": 0, "stdout": "hello\n", "stderr": "", "timedOut": false, "durationMs": 713, "error": null }
```

| Status | Meaning |
|---|---|
| 200 | A run happened. Check `ok`, `timedOut`, `exitCode`, and `error` in the body. |
| 400 | Bad request (invalid JSON, missing `image`, bad limits, unknown field). Nothing ran. |
| 404 / 405 | Unknown path or wrong method. |
| 413 | Body is larger than 64 KB. |

Rules for callers:
- `dockerArgs` is not accepted, so a caller cannot add flags such as `--privileged` or mount host folders.
- `timeoutMs` can be at most 5 minutes.
- `GET /health` returns `{"status":"ok"}`.

Day 6 adds a client for the workflow side (`src/integration/executionClient.ts`):

```ts
import { executeRemote, toStepOutcome } from "./src/integration/executionClient.js";

const response = await executeRemote("http://127.0.0.1:4000", {
  image: "alpine:3.20",
  command: ["echo", "hello"],
  timeoutMs: 10_000,
});
const step = toStepOutcome(response);
// step.status: "COMPLETED" | "FAILED"
// step.reason: "OK" | "TIMEOUT" | "ERROR"
```

- `executeRemote` never throws. A service that is down, a bad request, or a client wait limit all return `ok: false` with a clear `error`.
- `toStepOutcome` maps the result to the team's status words (`COMPLETED` / `FAILED`) and a reason.
## Backend wire-up

The main backend calls the internal execution service for `container` workflow nodes. In Kubernetes, it sends the request to the ClusterIP service using `SANDBOX_EXECUTION_TOKEN`; the service creates the restricted Job and returns bounded command output.

Helper used by that file (also local): `backend/services/containerExecutionClient.js`

Example container node data:
```json
{
  "label": "Run echo",
  "nodeType": "container",
  "image": "alpine:3.20",
  "command": ["echo", "hello"],
  "timeoutMs": 10000
}
```

For local Docker mode, set `EXECUTION_SERVICE_URL` (default `http://127.0.0.1:4000`) and start this service with `npm run serve` in `sandbox-reliability` before running a workflow. Kubernetes mode uses `SANDBOX_EXECUTION_URL` in the main backend ConfigMap.

## Kubernetes execution mode

The same HTTP service can use Kubernetes Jobs instead of the Docker CLI by setting `SANDBOX_RUNTIME=kubernetes`. It creates restricted Jobs in `KUBERNETES_JOB_NAMESPACE` (default `zaalima-sandbox-runs`) using the service account mounted in the sandbox-service pod. See `deploy/k8s/sandbox-runtime.yaml` and `docs/WEEK4-OPERATIONS.md` for the RBAC, namespace policies, image build, and deployment steps. NetworkPolicy must be enforced by the cluster CNI for the no-network sandbox guarantee; vanilla Minikube does not enforce it by default.

Docker Desktop must be running only for local Docker mode. Per-user installs may need PATH set, or the runner finds:
`%LOCALAPPDATA%\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`

## Container security defaults (Security week, Day 1)
Every container run now starts locked down:

| Setting | What it does |
|---|---|
| `--cap-drop ALL` | Removes all Linux capabilities |
| `--security-opt no-new-privileges` | The job cannot gain new privileges |
| `--read-only` | The root filesystem cannot be written |
| `--tmpfs /tmp:rw,noexec,nosuid,size=64m` | Small writable `/tmp`; programs cannot run from it |
| `--user 65534:65534` | Runs as `nobody`, not root |

These flags are always on. Callers cannot turn them off through the HTTP service.
Tests are in `tests/containerSecurity.test.ts`.

## Tenant isolation (Security week, Day 2)
Every container run is labeled so one tenant cannot list or clean up another tenant's work:

| Label | Meaning |
|---|---|
| `zalima.managed=true` | Created by our runner |
| `zalima.tenant=<tenantId>` | Owner tenant |
| `zalima.execution=<executionId>` | Workflow execution |

- Container name shape: `zalima-<tenant>-<id>`
- Defaults: `tenantId` = `local`, `executionId` = short random id
- `listContainersForTenant(tenantId)` returns only that tenant's containers
- `cleanupTenantContainers(tenantId)` removes only that tenant's containers
- Bad ids are rejected (`letters`, digits, `.`, `_`, `-` only)

`POST /execute` accepts optional `tenantId` and `executionId`. Tests: `tests/containerIsolation.test.ts`.

## Parallel runs, error codes, startup sweep (Security week, Day 3)

Every result includes a stable `errorCode`:

| Code | Meaning |
|---|---|
| `OK` | Command finished with exit code 0 |
| `TIMEOUT` | Job was stopped at the time limit |
| `START_FAILED` | Docker could not start the container |
| `COMMAND_FAILED` | Container ran, command exited non-zero |
| `INVALID_LIMITS` | Bad `limits` (nothing started) |
| `INVALID_ISOLATION` | Bad `tenantId` / `executionId` |
| `SERVICE_ERROR` | HTTP client could not reach the service |

- `runManyInParallel(inputs)` runs several jobs at once and returns results in the same order.
- `sweepLeftoverContainers()` removes every leftover managed container. The execution service calls this on startup (`npm run serve`).
- Tests: `tests/containerDay3.test.ts`.

## Security week final checklist (Day 5)
Mapped to Tuhin's Docker & Execution Environment list:

| Team item | Status |
|---|---|
| Integrate Docker with workflow execution | Done (`POST /execute` + client; backend wire shared separately) |
| Isolated workflow execution environments | Done (containers + tenant labels) |
| Container resource restrictions | Done (CPU, memory, pids, network none) |
| Execution timeout handling | Done |
| Handle Docker container failures | Done (`START_FAILED` / `COMMAND_FAILED`) |
| Automatic container cleanup | Done (failed-run cleanup + startup sweep) |
| Tenant execution isolation | Done |
| Test multiple workflow executions | Done (`runManyInParallel`, 5 jobs) |
| Execution environment error handling | Done (`errorCode`) |
| Docker security and reliability testing | Done (security tests + final 102-test pass) |

Final Day 5 verification (this machine):
- `npm run typecheck` clean
- `npm test` → **102 passed**
- No leftover `zalima.managed` containers
- `backend/` stays local / gitignored; share `executionServices.js` with Tuhin on WhatsApp

## Commands
```
npm install
npm test        # run tests
npm run demo    # see the sandbox in action
npm run typecheck
npm run serve   # execution HTTP service (port 4000)
```
