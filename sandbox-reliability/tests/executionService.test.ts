import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dockerAvailable } from "../src/container/runInContainer.js";
import {
  MAX_TIMEOUT_MS,
  createExecutionServer,
  parseExecuteRequest,
  toExecuteResponse,
} from "../src/service/executionService.js";

const hasDocker = await dockerAvailable();

describe("parseExecuteRequest (Week 3 Day 5)", () => {
  it("accepts a minimal request and fills defaults", () => {
    const parsed = parseExecuteRequest({ image: "alpine:3.20" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.image).toBe("alpine:3.20");
    expect(parsed.value.timeoutMs).toBe(30_000);
    expect(parsed.value.limits).toEqual({
      memoryMb: 256,
      cpus: 1,
      pidsLimit: 128,
      network: "none",
    });
  });

  it("rejects a body that is not an object", () => {
    expect(parseExecuteRequest([1, 2])).toMatchObject({ ok: false });
    expect(parseExecuteRequest("hello")).toMatchObject({ ok: false });
  });

  it("rejects a missing image", () => {
    expect(parseExecuteRequest({ command: ["echo"] })).toMatchObject({
      ok: false,
      error: "image must be a non-empty string",
    });
  });

  it("never allows dockerArgs from a caller", () => {
    expect(parseExecuteRequest({ image: "alpine", dockerArgs: ["--privileged"] })).toMatchObject({
      ok: false,
      error: "dockerArgs is not allowed in requests",
    });
  });

  it("rejects unknown fields and unknown limits", () => {
    expect(parseExecuteRequest({ image: "alpine", foo: 1 })).toMatchObject({ ok: false });
    expect(parseExecuteRequest({ image: "alpine", limits: { gpu: 1 } })).toMatchObject({ ok: false });
  });

  it("rejects a timeout above the maximum", () => {
    const parsed = parseExecuteRequest({ image: "alpine", timeoutMs: MAX_TIMEOUT_MS + 1 });
    expect(parsed).toMatchObject({ ok: false });
  });

  it("rejects invalid limit values", () => {
    expect(parseExecuteRequest({ image: "alpine", limits: { memoryMb: 1 } })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/invalid limits/),
    });
  });

  it("rejects a command that is not a list of strings", () => {
    expect(parseExecuteRequest({ image: "alpine", command: "echo hi" })).toMatchObject({ ok: false });
    expect(parseExecuteRequest({ image: "alpine", command: [1] })).toMatchObject({ ok: false });
  });
});

describe("toExecuteResponse", () => {
  it("returns exactly the standard fields", () => {
    const response = toExecuteResponse({
      ok: true,
      exitCode: 0,
      stdout: "hi\n",
      stderr: "",
      durationMs: 12,
      timedOut: false,
      startFailed: false,
      errorCode: "OK",
      containerName: "zalima-x",
      tenantId: "local",
      executionId: "exec_x",
    });
    expect(Object.keys(response).sort()).toEqual(
      ["durationMs", "error", "errorCode", "exitCode", "ok", "stderr", "stdout", "timedOut"].sort(),
    );
    expect(response.error).toBeNull();
    expect(response.errorCode).toBe("OK");
  });
});

describe("POST /execute over HTTP (Week 3 Day 5)", () => {
  const server = createExecutionServer();
  let base = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("GET /health returns ok", async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("returns 400 for invalid JSON", async () => {
    const res = await fetch(`${base}/execute`, { method: "POST", body: "{not json" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not valid JSON/);
  });

  it("returns 400 for a missing image", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ command: ["echo"] }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown path and 405 for GET /execute", async () => {
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/execute`)).status).toBe(405);
  });

  it("returns 413 for a body that is too large", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      body: "x".repeat(70 * 1024),
    });
    expect(res.status).toBe(413);
  });

  it.skipIf(!hasDocker)("runs a command and returns the standard result shape", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        image: "alpine:3.20",
        command: ["echo", "day5"],
        timeoutMs: 60_000,
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      exitCode: 0,
      timedOut: false,
      error: null,
      errorCode: "OK",
    });
    expect(body.stdout.trim()).toBe("day5");
    expect(typeof body.durationMs).toBe("number");
    expect(Object.keys(body).sort()).toEqual(
      ["durationMs", "error", "errorCode", "exitCode", "ok", "stderr", "stdout", "timedOut"].sort(),
    );
  }, 120_000);

  it.skipIf(!hasDocker)("reports a timeout with status 200 and timedOut true", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image: "alpine:3.20", command: ["sleep", "60"], timeoutMs: 4_000 }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, timedOut: true, exitCode: null, errorCode: "TIMEOUT" });
    expect(body.error).toMatch(/timed out/);
  }, 120_000);

  it.skipIf(!hasDocker)("reports a failing command with its exit code", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image: "alpine:3.20", command: ["sh", "-c", "exit 7"] }),
    });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: false, exitCode: 7, timedOut: false });
  }, 120_000);

  it.skipIf(!hasDocker)("reports a bad image name as a start failure", async () => {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image: "Bad Image!!" }),
    });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: false, exitCode: 125 });
    expect(body.error).toMatch(/container failed to start/);
  }, 120_000);
});
