const ivm = require("isolated-vm");

const DEFAULT_LIMITS = Object.freeze({
    timeoutMs: 1000,
    memoryMb: 32,
    maxOutputBytes: 100_000
});
const MAX_INPUT_BYTES = 64 * 1024;
const MAX_SCRIPT_BYTES = 64 * 1024;
const MAX_LOG_ENTRIES = 100;
const MAX_LOG_BYTES = 8 * 1024;

const runUserScript = async (code, input, requestedLimits = {}) => {
    if (typeof code !== "string" || Buffer.byteLength(code) > MAX_SCRIPT_BYTES) {
        return { ok: false, error: "Transformation script is missing or too large", durationMs: 0, logs: [] };
    }

    let serializedInput;
    try {
        serializedInput = JSON.stringify(input);
    } catch {
        return { ok: false, error: "Transformation input must be JSON-serializable", durationMs: 0, logs: [] };
    }
    if (serializedInput === undefined || Buffer.byteLength(serializedInput) > MAX_INPUT_BYTES) {
        return { ok: false, error: "Transformation input is missing or too large", durationMs: 0, logs: [] };
    }

    const limits = {
        timeoutMs: requestedLimits.timeoutMs ?? DEFAULT_LIMITS.timeoutMs,
        memoryMb: requestedLimits.memoryMb ?? DEFAULT_LIMITS.memoryMb,
        maxOutputBytes: requestedLimits.maxOutputBytes ?? DEFAULT_LIMITS.maxOutputBytes
    };
    if (
        !Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 1 || limits.timeoutMs > 5000 ||
        !Number.isInteger(limits.memoryMb) || limits.memoryMb < 8 || limits.memoryMb > 64 ||
        !Number.isInteger(limits.maxOutputBytes) || limits.maxOutputBytes < 1 || limits.maxOutputBytes > DEFAULT_LIMITS.maxOutputBytes
    ) {
        return { ok: false, error: "Transformation limits are invalid", durationMs: 0, logs: [] };
    }

    const startedAt = Date.now();
    const logs = [];
    let loggedBytes = 0;
    const isolate = new ivm.Isolate({ memoryLimit: limits.memoryMb });

    try {
        const context = await isolate.createContext();
        const logReference = new ivm.Reference((line) => {
            if (logs.length >= MAX_LOG_ENTRIES || loggedBytes >= MAX_LOG_BYTES) return;
            const remainingBytes = MAX_LOG_BYTES - loggedBytes;
            let clipped = line;
            while (Buffer.byteLength(clipped) > remainingBytes) {
                clipped = clipped.slice(0, -1);
            }
            logs.push(clipped);
            loggedBytes += Buffer.byteLength(clipped);
        });

        await context.evalClosure(
            `let count = 0;
             let bytes = 0;
             globalThis.log = (...parts) => {
               if (count >= $1 || bytes >= $2) return;
               const line = parts.map((part) => String(part)).join(" ");
               const clipped = line.slice(0, $2 - bytes);
               count += 1;
               bytes += clipped.length;
               $0.applySync(undefined, [clipped], {
                 arguments: { copy: true },
                 timeout: 100
               });
             };`,
            [logReference, MAX_LOG_ENTRIES, MAX_LOG_BYTES]
        );

        await context.global.set("__input", serializedInput);
        const script = await isolate.compileScript(
            `JSON.stringify((function (input) { ${code}\n})(JSON.parse(__input)))`
        );
        const raw = await script.run(context, { timeout: limits.timeoutMs });

        if (typeof raw !== "string" || Buffer.byteLength(raw) > limits.maxOutputBytes) {
            throw new Error("Transformation output exceeded its size limit");
        }

        return {
            ok: true,
            result: JSON.parse(raw),
            durationMs: Date.now() - startedAt,
            logs
        };
    } catch (error) {
        return {
            ok: false,
            error: error instanceof Error ? error.message : "Transformation failed",
            durationMs: Date.now() - startedAt,
            logs
        };
    } finally {
        if (!isolate.isDisposed) isolate.dispose();
    }
};

module.exports = { runUserScript, DEFAULT_LIMITS };
