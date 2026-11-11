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
