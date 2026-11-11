import ivm from "isolated-vm";

export type SandboxLimits = {
  timeoutMs: number; // stops infinite loops
  memoryMb: number; // stops memory bombs
  maxOutputBytes: number; // stops huge results
};

export type SandboxResult =
  | { ok: true; result: unknown; durationMs: number }
  | { ok: false; error: string; durationMs: number };

export const DEFAULT_LIMITS: SandboxLimits = {
  timeoutMs: 1000,
  memoryMb: 32,
  maxOutputBytes: 100_000,
};

/**
 * Runs untrusted user JavaScript in a separate V8 isolate.
 * The script only sees `input`. It has no require, process, fs or network.
 * The script must `return` a value.
 */
export async function runUserScript(
  code: string,
  input: unknown,
  limits: Partial<SandboxLimits> = {},
): Promise<SandboxResult> {
  const l = { ...DEFAULT_LIMITS, ...limits };
  const start = Date.now();
  const isolate = new ivm.Isolate({ memoryLimit: l.memoryMb });

  try {
    const context = await isolate.createContext();
    // Pass input as a JSON string: a safe copy, no shared references.
    await context.global.set("__input", JSON.stringify(input));

    const script = await isolate.compileScript(
      `JSON.stringify((function (input) { ${code}\n})(JSON.parse(__input)))`,
    );
    const raw = (await script.run(context, { timeout: l.timeoutMs })) as
      | string
      | undefined;

    if (raw === undefined) {
      return { ok: true, result: undefined, durationMs: Date.now() - start };
    }
    if (Buffer.byteLength(raw) > l.maxOutputBytes) {
      throw new Error("Output too large");
    }
    return { ok: true, result: JSON.parse(raw), durationMs: Date.now() - start };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message, durationMs: Date.now() - start };
  } finally {
    if (!isolate.isDisposed) isolate.dispose(); // always free memory
  }
}
