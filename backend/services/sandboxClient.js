const { getSandboxInternalToken } = require("../config/sandboxAuth");
const metrics = require("./metricsService");

const runUserTransform = async (code, input) => {
    const startedAt = Date.now();
    metrics.increment("sandbox.requests.active");
    metrics.increment("sandbox.requests.started");
    const port = Number(process.env.SANDBOX_PORT || 4001);
    let response;
    try {
        response = await fetch(`http://127.0.0.1:${port}/transform`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${getSandboxInternalToken()}`,
                "content-type": "application/json"
            },
            body: JSON.stringify({ code, input }),
            signal: AbortSignal.timeout(7000)
        });
    } catch {
        metrics.increment("sandbox.requests.failed");
        throw new Error("Sandbox service is unavailable");
    } finally {
        metrics.increment("sandbox.requests.active", -1);
        metrics.observe("sandbox.request.duration", Date.now() - startedAt);
    }

    const result = await response.json().catch(() => null);
    if (Number.isFinite(result?.durationMs)) {
        metrics.observe("sandbox.transform.duration", result.durationMs);
    }
    if (!response.ok || !result || result.ok !== true) {
        metrics.increment("sandbox.requests.failed");
        const message = typeof result?.error === "string"
            ? result.error
            : "Transformation script failed";
        throw new Error(message);
    }

    metrics.increment("sandbox.requests.completed");
    return result;
};

module.exports = { runUserTransform };
