const test = require("node:test");
const assert = require("node:assert/strict");
const { assertExecutionTransition } = require("../utils/executionStateMachine");
const { generateApiKey, hashApiKey } = require("../utils/apiKeyUtils");
const metrics = require("../services/metricsService");

test("permits each documented execution state transition", () => {
    for (const [from, to] of [
        ["pending", "running"], ["pending", "failed"], ["running", "completed"],
        ["running", "compensating"], ["running", "failed"],
        ["compensating", "rolled_back"], ["compensating", "failed"]
    ]) assert.doesNotThrow(() => assertExecutionTransition(from, to));
});

test("rejects terminal-state transitions and unknown states", () => {
    for (const [from, to] of [
        ["completed", "running"], ["rolled_back", "completed"],
        ["failed", "running"], ["pending", "completed"], ["unknown", "running"]
    ]) assert.throws(() => assertExecutionTransition(from, to), /Invalid execution status transition/);
});

test("generates unique, correctly shaped API keys and stable SHA-256 hashes", () => {
    const first = generateApiKey();
    const second = generateApiKey();
    assert.match(first, /^zaalima_[a-f0-9]{64}$/);
    assert.notEqual(first, second);
    assert.equal(hashApiKey(first), hashApiKey(first));
    assert.match(hashApiKey(first), /^[a-f0-9]{64}$/);
    assert.notEqual(hashApiKey(first), hashApiKey(second));
});

test("metrics reject invalid durations and retain only the latest 1,000 samples", () => {
    metrics.observe("test.duration", -1);
    metrics.observe("test.duration", Number.NaN);
    for (let value = 1; value <= 1005; value++) metrics.observe("test.duration", value);
    const summary = metrics.snapshot().latency["test.duration"];
    assert.deepEqual(summary, {
        count: 1000,
        averageMs: 506,
        p50Ms: 505,
        p95Ms: 955,
        maxMs: 1005
    });
});

test("metrics counters support increments, decrements, and a zero floor", () => {
    metrics.increment("test.counter", 3);
    metrics.increment("test.counter", -1);
    metrics.increment("test.counter", -20);
    assert.equal(metrics.snapshot().counters["test.counter"], 0);
});

test("Prometheus output exposes sanitized counter and latency series", () => {
    metrics.increment("test.metric-name", 2);
    metrics.observe("test.metric-name", 8);
    const output = metrics.prometheus();
    assert.match(output, /zaalima_test_metric_name 2/);
    assert.match(output, /zaalima_test_metric_name_milliseconds_count 1/);
});
