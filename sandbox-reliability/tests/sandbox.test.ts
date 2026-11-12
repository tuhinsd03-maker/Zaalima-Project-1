import { describe, it, expect } from "vitest";
import { runUserScript } from "../src/sandbox/runUserScript.js";

describe("runUserScript (Day 1: basics)", () => {
  it("transforms input and returns the result", async () => {
    const r = await runUserScript("return { double: input.n * 2 };", { n: 21 });
    expect(r).toMatchObject({ ok: true, result: { double: 42 } });
  });

  it("returns ok with undefined when the script returns nothing", async () => {
    const r = await runUserScript("var x = 1;", {});
    expect(r).toMatchObject({ ok: true, result: undefined });
  });

  it("reports syntax errors instead of crashing", async () => {
    const r = await runUserScript("return (;", {});
    expect(r.ok).toBe(false);
  });

  it("stops an infinite loop with a timeout", async () => {
    const r = await runUserScript("while(true){}", {}, { timeoutMs: 200 });
    expect(r.ok).toBe(false);
  });

  it("cannot access process or require", async () => {
    const a = await runUserScript("return process.env;", {});
    const b = await runUserScript("return require('fs');", {});
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
  });
});

describe("runUserScript (Day 2: security)", () => {
  it("exposes a safe log() helper", async () => {
    const r = await runUserScript(
      'log("hello", input.name); return input.name;',
      { name: "Asha" },
    );
    expect(r).toMatchObject({ ok: true, result: "Asha", logs: ["hello Asha"] });
  });

  it("rejects huge output", async () => {
    const r = await runUserScript(
      'return "x".repeat(50000);',
      {},
      { maxOutputBytes: 1000 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/too large/i);
  });

  it("stops a memory bomb", async () => {
    const r = await runUserScript(
      "var a = []; while (true) { a.push(new Array(1e6).fill('x')); }",
      {},
      { memoryMb: 8, timeoutMs: 2000 },
    );
    expect(r.ok).toBe(false);
  }, 10000);

  it("does not leak data between two separate runs", async () => {
    await runUserScript('globalThis.stolen = "tenant-A-secret"; return 1;', {});
    const r = await runUserScript("return globalThis.stolen;", {});
    expect(r).toMatchObject({ ok: true, result: undefined });
  });

  it("cannot mutate the host input object through references", async () => {
    const host = { password: "secret" };
    await runUserScript('input.password = "hacked"; return input;', host);
    expect(host.password).toBe("secret");
  });

  it("blocks classic constructor escape for process", async () => {
    const r = await runUserScript(
      'return (function(){ return this.constructor.constructor("return process")(); })();',
      {},
    );
    expect(r.ok).toBe(false);
  });

  it("has no fetch / network globals", async () => {
    const r = await runUserScript("return typeof fetch;", {});
    expect(r).toMatchObject({ ok: true, result: "undefined" });
  });
});
