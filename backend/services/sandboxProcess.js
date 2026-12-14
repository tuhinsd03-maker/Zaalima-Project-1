const { randomBytes } = require("node:crypto");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { setSandboxInternalToken } = require("../config/sandboxAuth");

let sandboxProcess;

const sleep = (milliseconds) =>
    new Promise(resolve => setTimeout(resolve, milliseconds));

const startSandboxProcess = async () => {
    if (sandboxProcess) return sandboxProcess;

    const port = Number(process.env.SANDBOX_PORT || 4001);
    const token = randomBytes(32).toString("hex");
    setSandboxInternalToken(token);

    const safeEnvironment = {
        PATH: process.env.PATH || "",
        SANDBOX_HOST: "127.0.0.1",
        SANDBOX_PORT: String(port),
        SANDBOX_INTERNAL_TOKEN: token
    };
    for (const key of ["SYSTEMROOT", "WINDIR", "TEMP", "TMP"]) {
        if (process.env[key]) safeEnvironment[key] = process.env[key];
    }

    const child = spawn(
        process.execPath,
        ["--no-node-snapshot", path.join(__dirname, "..", "sandbox", "server.js")],
        {
            cwd: require("node:os").tmpdir(),
            env: safeEnvironment,
            stdio: ["ignore", "ignore", "pipe"],
            windowsHide: true
        }
    );
    sandboxProcess = child;

    let spawnError;
    let startupOutput = "";
    child.once("error", error => { spawnError = error; });
    child.stderr?.on("data", chunk => {
        startupOutput = `${startupOutput}${chunk.toString("utf8")}`.slice(-4096);
    });

    const startupFailure = (fallback) => {
        const diagnostic = startupOutput.replaceAll(token, "[redacted]").trim();
        if (diagnostic.includes("EADDRINUSE")) {
            return `Sandbox port ${port} is already in use. Stop the other backend/sandbox process or set SANDBOX_PORT to a free port.`;
        }
        return diagnostic ? `${fallback}: ${diagnostic}` : fallback;
    };

    child.once("exit", () => {
        if (sandboxProcess === child) sandboxProcess = null;
    });

    const healthUrl = `http://127.0.0.1:${port}/health`;
    for (let attempt = 0; attempt < 40; attempt++) {
        if (spawnError) {
            sandboxProcess = null;
            throw new Error(startupFailure(`Sandbox service could not start: ${spawnError.message}`));
        }
        if (child.exitCode !== null || child.signalCode !== null) {
            sandboxProcess = null;
            throw new Error(startupFailure("Sandbox service exited during startup"));
        }
        try {
            const response = await fetch(healthUrl, {
                headers: { authorization: `Bearer ${token}` },
                signal: AbortSignal.timeout(500)
            });
            if (response.ok) return child;
        } catch {
            // Give the child process time to bind its loopback-only port.
        }
        await sleep(250);
    }

    child.kill();
    sandboxProcess = null;
    throw new Error(startupFailure("Sandbox service did not become ready"));
};

const stopSandboxProcess = async () => {
    if (!sandboxProcess) return;
    const child = sandboxProcess;
    sandboxProcess = null;
    if (child.exitCode !== null || child.signalCode !== null) return;

    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill();
    await Promise.race([exited, sleep(3000)]);
};

const isSandboxProcessReady = () => Boolean(
    sandboxProcess && sandboxProcess.exitCode === null && sandboxProcess.signalCode === null
);

module.exports = { startSandboxProcess, stopSandboxProcess, isSandboxProcessReady };
