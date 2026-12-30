# Zaalima Flow

React and TypeScript workflow dashboard backed by the existing Express, MongoDB, sandbox, and WebSocket services.

## Run locally

Start MongoDB and configure the backend using the existing `backend/.env` file. Keep secrets in that file; the frontend does not read or bundle it.

In separate terminals from the project root, start the backend, realtime service, and frontend:

```powershell
cd backend
npm start
```

```powershell
cd realtime-prototype
npm start
```

```powershell
npm.cmd run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`) while developing. To have the backend serve the app at `http://localhost:3000`, run `npm.cmd run build` from the project root, then start/restart the backend. The backend serves the built `dist` app at `/` and keeps API routes under `/api`. The Vite development server proxies `/api` to port 3000 and `/ws` to port 8080.

## Frontend integration

- Connect with a tenant API key to view workflows, executions, usage, live traces, and dead letters.
- Edit an existing workflow from the workflow list, or create a new workflow in the canvas. Save before running.
- The admin panel uses the existing `x-admin-secret` protected tenant and metrics routes. Admin and tenant keys are held in page memory; tenant keys can be generated and connected from the panel.
- For separate frontend/backend deployments, set the frontend build variables `VITE_API_URL` and `VITE_WS_URL` to the public API and WebSocket base URLs. Configure the realtime service's `WS_ALLOWED_ORIGINS` to include the frontend origin. These are endpoint settings, not credentials.
- Kubernetes worker autoscaling resources and staging instructions are in `deploy/k8s/zaalima.yaml` and `docs/WEEK4-OPERATIONS.md`.
- AWS ECS/Fargate, ECR, HTTPS routing, and worker autoscaling configuration are in `deploy/aws/`.
- Kubernetes container execution uses restricted short-lived Jobs from the `sandbox-reliability` service; setup notes are in `docs/WEEK4-OPERATIONS.md`.
- The local cluster workflow and temporary Secret prompt are documented alongside the Kubernetes manifest; do not put staging values into committed YAML.

## Checks

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```
