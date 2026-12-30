# Week 4 operations

## Tenant quotas

The existing admin tenant update route accepts an optional `quotas` object with these positive integer fields:

`maxWorkflows`, `maxDailyExecutions`, and `maxConcurrentExecutions`. Configure only company-approved values; none are supplied in the project brief.

Limits are omitted by default because the project brief and team archive do not define plan values. Existing tenants therefore keep their current behavior until an administrator configures limits. Quota checks use atomic MongoDB counters/leases across backend instances; rejected requests return HTTP 429. `GET /api/executions/usage` returns the authenticated tenant's current UTC-day usage and configured limits. A hard process crash between a quota reservation and its document insert can leave daily/workflow usage slightly overstated; transactionally pairing those writes is a follow-up if exact accounting is required.

## Monitoring

`GET /api/admin/metrics`, protected by the existing `x-admin-secret` middleware, reports process uptime, workflow/execution/step/retry/sandbox/compensation/dead-letter counters, and latency summaries (count, average, p50, p95, max). `GET /api/admin/metrics/prometheus` returns scrape-friendly counters, gauges, and latency summaries. Latency summaries retain the latest 1,000 observations per metric in process memory. Scrape every backend instance; metrics are process-local and reset when an instance restarts. MongoDB tenant usage counters are durable and shared.

`GET /healthz` checks MongoDB and the sandbox child process and returns 503 when either is unavailable.

## Automated backend tests

Run `npm test` from the repository root or `npm test` from `backend/`. The Node.js built-in test runner covers workflow graph validation and reachability, cycle detection, execution-state transitions, API-key helpers, and the bounded in-memory metrics window. These are fast unit tests and do not need MongoDB. They complement the separate 1,000-execution load run below; they do not replace it.

## 1,000-execution stress run

`npm run stress` sends at least 1,000 concurrent executions through the HTTP API. Use only a disposable test tenant and a dedicated linear Start-to-End workflow with passive Start/Task/Email/End nodes and no scripts, webhooks, or compensation actions. The runner preflights the backend, tenant ownership, graph shape, and configured tenant quotas. It deliberately retains the execution records so results can be audited; reset the test database separately after review if required.

The default API rate limit is 100 requests per 15 minutes. On an isolated test backend only, set `API_RATE_LIMIT_MAX` to at least the requested concurrency plus the three preflight requests, then restart the backend. Do not raise the production rate limit for this test. Supply `STRESS_TEST_API_KEY`, `STRESS_TEST_WORKFLOW_ID`, and optionally `STRESS_TEST_BASE_URL` and `STRESS_TEST_CONCURRENCY` through the test shell environment. Before running, set `STRESS_TEST_CONFIRM=I_ACKNOWLEDGE_1000_PERSISTED_TEST_EXECUTIONS`. The runner never prints the API key.

Each stress request waits up to 10 minutes by default (`STRESS_TEST_REQUEST_TIMEOUT_MS` can override it). High-concurrency runs can take longer than ordinary API requests to return even when the backend continues processing them; compare the runner summary with persisted execution status before retrying a timed-out run.

## User-code isolation choice

The project keeps the teammate-provided `isolated-vm` runner behind its existing child-process boundary. Worker Threads are useful for CPU parallelism, but share the Node process and are not the isolation boundary for untrusted workflow code ([Node.js Worker Threads documentation](https://nodejs.org/api/worker_threads.html)). The upstream `isolated-vm` guidance warns that a V8 isolate alone is not a complete security boundary and recommends keeping it in a different Node process ([security guidance](https://github.com/laverdet/isolated-vm/blob/main/README.md)). The backend uses Node 26 with `isolated-vm` 7.x (currently locked to 7.0.2); keep this native dependency patched and reviewed, especially given the upstream [2026 advisory](https://github.com/laverdet/isolated-vm/security/advisories/GHSA-864f-rcv7-6rh4), fixed in 7.0.1. For production, deploy the runner with OS/container restrictions and no database credentials; this implementation passes a minimal environment to the runner process but does not yet move it to a separately managed sandbox container.

## Container deployment

The Dockerfiles provide provider-neutral images for the existing API and realtime processes. MongoDB remains an external deployment dependency because event triggering uses MongoDB change streams. Supply environment variables through the deployment platform's secret/environment facility; `.env` files are excluded from images and build contexts.

From the repository root:

```sh
docker build -f backend/Dockerfile -t zaalima-backend .
docker build -f realtime-prototype/Dockerfile -t zaalima-realtime .
docker run -d --name zaalima-backend --restart unless-stopped --env-file backend/.env -p 3000:3000 zaalima-backend
docker run -d --name zaalima-realtime --restart unless-stopped --env-file backend/.env -p 8080:8080 zaalima-realtime
```

Run the backend on port 3000 and the realtime service on port 8080. Both need the same `MONGODB_URI`, `MONGODB_DB`, and `WORKFLOW_EVENTS_COLLECTION`; the realtime process also needs `WS_ALLOWED_ORIGINS`. The backend needs `ADMIN_SECRET` for its admin routes. The backend starts its isolated transform child itself. Mount or inject secrets at runtime; do not copy `.env` into an image. The backend can scale horizontally: execution claims and quota counters are shared through MongoDB, and the concurrent quota uses renewable leases that expire after a crashed process. Scrape each backend instance because latency samples and metrics counters are process-local. Lease expiry frees a quota slot, but it does not resume or compensate an execution interrupted by a crash; monitor stale `pending`, `running`, and `compensating` executions until recovery policy is defined.

Before production rollout, set explicit tenant quota values, configure allowed browser origins, verify MongoDB change-stream support and network access, and scrape every backend instance. Exact plan limits, target hosting provider, replica counts, retention periods, and alert thresholds remain team/company decisions not present in the supplied brief.

## Kubernetes worker autoscaling demo

The API keeps handling direct `POST /api/executions` requests synchronously. The autoscaled worker deployment consumes the existing MongoDB change-stream events using the existing atomic event claim. The API deployment disables its embedded event listener so only the dedicated worker group consumes those events. Scale-down uses a 300-second termination grace period and the listener drains in-flight handlers on SIGTERM.

`deploy/k8s/zaalima.yaml` defines API and realtime Deployments/Services plus a workflow-worker Deployment and CPU/memory HPA (1 to 10 replicas). It requires a Kubernetes cluster, Metrics Server, locally loaded backend/realtime images, and a `zaalima-secrets` Secret with `MONGODB_URI` and `ADMIN_SECRET`. Configure `WS_ALLOWED_ORIGINS` for the real frontend origin before applying. Do not commit Secret manifests or `.env` values. For a registry-based deployment, replace the local image tags with the registry image names.

For a local cluster, first build `zaalima-backend:demo` and `zaalima-realtime:demo` using the Docker commands above. Load them into the cluster when it does not share Docker's local image store (for example, `kind load docker-image zaalima-backend:demo zaalima-realtime:demo`). Create the namespace and prompted Secret before applying workloads:

```powershell
kubectl apply -f deploy/k8s/namespace.yaml
./deploy/k8s/create-local-secret.ps1
kubectl apply -f deploy/k8s/zaalima.yaml
```

The manifest now runs containers as UID 1000, drops Linux capabilities, and disables privilege escalation. The committed config map uses localhost as a development WebSocket origin; update `WS_ALLOWED_ORIGINS` to the actual browser origin before a staging apply.

For a staging demonstration, set the staging API rate limit to at least 1,500 requests, apply the manifests, and watch `kubectl get hpa,pods -n zaalima -w`. Run `npm run stress` with `STRESS_TEST_MODE=events`, a dedicated staging tenant/workflow, and no scripts, webhooks, or compensation actions. This sends accepted events to MongoDB; the autoscaled workers claim and execute them. The runner reports accepted/completed/failed/pending counts and completion throughput. CPU-based HPA scaling is observable only if the workload drives worker CPU above the configured target; MongoDB capacity can become the limiting resource before the worker replica maximum.

### Container execution nodes

The `container` workflow node uses the `sandbox-reliability` execution API. In Kubernetes mode, the API creates one short-lived Job in the separate `zaalima-sandbox-runs` namespace, waits for its result, reads bounded logs, then deletes the Job. It does not mount the Docker socket. Jobs use the restricted Pod Security profile, no service-account token, read-only root filesystems, resource limits, and a namespace-wide default-deny NetworkPolicy.

NetworkPolicy enforcement depends on the cluster CNI. A default Minikube cluster does not enforce NetworkPolicy; use a supported CNI such as Calico before running untrusted container nodes. Creating the policy object alone does not block traffic. The sandbox limits one execution to 512 MiB, 2 CPU, and 5 minutes, and requires `network: none`. Per-job PID limits are controlled by kubelet configuration, not the Job API; configure the node's pod PID limit if that control is required.

Build and load the updated backend and sandbox service images from the project root:

```powershell
docker build -f backend/Dockerfile -t zaalima-backend:demo .
docker build -f sandbox-reliability/Dockerfile -t zaalima-sandbox:demo .
minikube image load zaalima-backend:demo
minikube image load zaalima-sandbox:demo
```

Apply both namespaces and refresh the local secret. The secret script now also generates a private token for backend-to-sandbox calls:

```powershell
kubectl apply -f deploy/k8s/namespace.yaml
./deploy/k8s/create-local-secret.ps1
kubectl apply -f deploy/k8s/sandbox-runtime.yaml
kubectl apply -f deploy/k8s/zaalima.yaml
kubectl rollout restart deployment/zaalima-api deployment/zaalima-workflow-workers -n zaalima
```

The workflow editor now exposes a Container node. Its command field takes a JSON string array, for example `["echo","hello"]`; the command's stdout becomes the next step's input (parsed as JSON when valid, otherwise kept as text). Keep the internal execution service as a ClusterIP service and do not expose it through an Ingress or LoadBalancer.
