const MAX_TIMEOUT_MS = 5 * 60 * 1000;

const runContainerExecution = async (configuration, { tenantId, executionId }) => {
    const baseUrl = process.env.SANDBOX_EXECUTION_URL;
    const token = process.env.SANDBOX_EXECUTION_TOKEN;
    if (!baseUrl || !token) throw new Error("Kubernetes container sandbox is not configured");
    if (!configuration || typeof configuration !== "object" ||
        typeof configuration.image !== "string" || !configuration.image.trim()) {
        throw new Error("Container node requires an image");
    }
    let command = configuration.command;
    if (command === undefined && typeof configuration.commandJson === "string") {
        try {
            command = JSON.parse(configuration.commandJson);
        } catch {
            throw new Error("Container node command must be valid JSON");
        }
    }
    if (!Array.isArray(command) || command.length < 1 ||
        command.length > 32 || !command.every(part => typeof part === "string")) {
        throw new Error("Container node command must be a JSON array of strings");
    }

    const timeoutMs = configuration.timeoutMs ?? configuration.containerTimeoutMs ?? 30_000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
        throw new Error(`Container node timeout must be from 1 to ${MAX_TIMEOUT_MS} ms`);
    }

    let response;
    try {
        response = await fetch(`${baseUrl.replace(/\/$/, "")}/execute`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${token}`,
                "content-type": "application/json"
            },
            body: JSON.stringify({
                image: configuration.image,
                command,
                timeoutMs,
                limits: configuration.limits,
                tenantId,
                executionId
            }),
            signal: AbortSignal.timeout(timeoutMs + 20_000)
        });
    } catch {
        throw new Error("Kubernetes container sandbox is unavailable");
    }

    const result = await response.json().catch(() => null);
    if (!response.ok || !result || result.ok !== true) {
        throw new Error(typeof result?.error === "string" ? result.error : "Container execution failed");
    }
    return result;
};

module.exports = { runContainerExecution };
