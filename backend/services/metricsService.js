const counters = new Map();
const samples = new Map();
const MAX_SAMPLES = 1000;
const startedAt = new Date();

const increment = (name, amount = 1) => {
    counters.set(name, Math.max(0, (counters.get(name) || 0) + amount));
};

const observe = (name, milliseconds) => {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) return;
    const values = samples.get(name) || [];
    values.push(milliseconds);
    if (values.length > MAX_SAMPLES) values.shift();
    samples.set(name, values);
};

const summarize = (values) => {
    if (!values.length) return { count: 0, averageMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    const percentile = (p) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
    return {
        count: values.length,
        averageMs: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
        p50Ms: Math.round(percentile(0.5)),
        p95Ms: Math.round(percentile(0.95)),
        maxMs: Math.round(sorted[sorted.length - 1])
    };
};

const snapshot = () => ({
    scope: "process",
    window: "since-process-start; latency samples retain the latest 1000 observations per metric",
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    instanceId: process.env.HOSTNAME || process.env.COMPUTERNAME || "local",
    counters: Object.fromEntries(counters),
    latency: Object.fromEntries([...samples].map(([name, values]) => [name, summarize(values)]))
});

const prometheus = () => {
    const lines = [];
    for (const [name, value] of counters) {
        const metricName = `zaalima_${name.replace(/[^a-zA-Z0-9_]/g, "_")}`;
        const type = name.endsWith(".active") ? "gauge" : "counter";
        lines.push(`# TYPE ${metricName} ${type}`, `${metricName} ${value}`);
    }
    for (const [name, values] of samples) {
        const metricName = `zaalima_${name.replace(/[^a-zA-Z0-9_]/g, "_")}_milliseconds`;
        const summary = summarize(values);
        lines.push(`# TYPE ${metricName} summary`);
        lines.push(`${metricName}{quantile="0.5"} ${summary.p50Ms}`);
        lines.push(`${metricName}{quantile="0.95"} ${summary.p95Ms}`);
        lines.push(`${metricName}_sum ${values.reduce((sum, value) => sum + value, 0)}`);
        lines.push(`${metricName}_count ${summary.count}`);
    }
    return `${lines.join("\n")}\n`;
};

module.exports = { increment, observe, snapshot, prometheus };
