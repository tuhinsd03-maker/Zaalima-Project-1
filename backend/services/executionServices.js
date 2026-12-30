const { getDB } = require("../config/db");
const { ObjectId } = require("mongodb");
const dns = require("node:dns").promises;
const https = require("node:https");
const { isIP } = require("node:net");
const { createExecutionDocument } = require("../models/execution");
const { assertExecutionTransition } = require("../utils/executionStateMachine");
const { runUserTransform } = require("./sandboxClient");
const { runContainerExecution } = require("./containerExecutionClient");
const { saveDeadLetter } = require("./deadLetterService");
const { publishTrace } = require("./workflowTraceService");
const { reserveExecutionCapacity } = require("./tenantQuotaService");
const metrics = require("./metricsService");

const {
    validateWorkflow,
    validateWorkflowEdges,
    validateWorkflowReachability
} = require("../utils/dagValidation");
const { detectworkflowLoops } = require("../utils/detectworkflowLoops");
const { getExecutionOrder } = require("../utils/executeWorkflow");

const MAX_WEBHOOK_RESPONSE_BYTES = 1024 * 1024;
const MAX_WEBHOOK_REQUEST_BYTES = 1024 * 1024;
const WEBHOOK_TIMEOUT_MS = 15000;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

class WebhookError extends Error {
    constructor(message, retryable = false, status = null) {
        super(message);
        this.retryable = retryable;
        this.status = status;
    }
}

const getErrorMessage = (error) =>
    error instanceof Error ? error.message : "Workflow step failed";

const parseResponseBody = (text) => {
    if (!text) return null;

    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
};

const isPublicAddress = ({ address, family }) => {
    if (family === 4) {
        const [first, second, third] = address.split(".").map(Number);
        if (
            first === 0 || first === 10 || first === 127 || first >= 224 ||
            (first === 169 && second === 254) ||
            (first === 172 && second >= 16 && second <= 31) ||
            (first === 192 && second === 168) ||
            (first === 100 && second >= 64 && second <= 127) ||
            (first === 192 && second === 0 && third === 0) ||
            (first === 192 && second === 0 && third === 2) ||
            (first === 192 && second === 88 && third === 99) ||
            (first === 198 && (second === 18 || second === 19)) ||
            (first === 198 && second === 51 && third === 100) ||
            (first === 203 && second === 0 && third === 113)
        ) return false;
        return true;
    }

    if (family !== 6 || address.toLowerCase().startsWith("::ffff:")) return false;

    const firstGroup = Number.parseInt(address.split(":")[0], 16);
    const normalized = address.toLowerCase();
    return firstGroup >= 0x2000 && firstGroup <= 0x3fff &&
        !normalized.startsWith("2001:db8:") &&
        !normalized.startsWith("2001:0db8:") &&
        !normalized.startsWith("2001:0000:") &&
        !normalized.startsWith("2002:");
};

const resolvePublicAddresses = async (hostname) => {
    const unbracketedHost = hostname.replace(/^\[|\]$/g, "");
    let addresses;

    try {
        if (isIP(unbracketedHost)) {
            addresses = [{
                address: unbracketedHost,
                family: isIP(unbracketedHost)
            }];
        } else {
            addresses = await dns.lookup(unbracketedHost, {
                all: true,
                verbatim: true
            });
        }
    } catch {
        throw new WebhookError("Webhook host could not be resolved", true);
    }

    if (!addresses.length || addresses.some(address => !isPublicAddress(address))) {
        throw new Error("Webhook host must resolve only to public IP addresses");
    }

    return addresses;
};

const sendWebhookRequest = (url, method, headers, body, addresses) =>
    new Promise((resolve, reject) => {
        let settled = false;
        const finishWithError = (message) => {
            if (settled) return;
            settled = true;
            reject(new Error(message));
        };

        const request = https.request(url, {
            method,
            headers,
            lookup: (_hostname, options, callback) => {
                if (options?.all) {
                    callback(null, addresses);
                    return;
                }
                callback(null, addresses[0].address, addresses[0].family);
            }
        }, response => {
            const chunks = [];
            let size = 0;

            response.on("data", chunk => {
                size += chunk.length;
                if (size > MAX_WEBHOOK_RESPONSE_BYTES) {
                    request.destroy();
                    finishWithError("Webhook response exceeded the 1 MB limit");
                    return;
                }
                chunks.push(chunk);
            });

            response.on("end", () => {
                if (settled) return;
                const status = response.statusCode || 0;
                if (status < 200 || status >= 300) {
                    if (settled) return;
                    settled = true;
                    reject(new WebhookError(`Webhook returned HTTP ${status}`, RETRYABLE_STATUSES.has(status), status));
                    return;
                }

                settled = true;
                resolve({
                    status,
                    body: parseResponseBody(Buffer.concat(chunks).toString("utf8"))
                });
            });
            response.on("aborted", () => {
                if (settled) return;
                settled = true;
                reject(new WebhookError("Webhook response was interrupted", true));
            });
            response.on("error", () => {
                if (settled) return;
                settled = true;
                reject(new WebhookError("Webhook response could not be read", true));
            });
        });

        request.setTimeout(WEBHOOK_TIMEOUT_MS, () => {
            if (!settled) {
                settled = true;
                reject(new WebhookError("Webhook request timed out", true));
            }
            request.destroy();
        });
        request.on("error", error => {
            if (settled) return;
            settled = true;
            reject(new WebhookError(error.name === "AbortError" ? "Webhook request timed out" : "Webhook request failed", true));
        });

        if (body !== undefined) request.write(body);
        request.end();
    });

const callWebhook = async (configuration, input) => {
    if (!configuration || typeof configuration !== "object") {
        throw new Error("Webhook configuration is missing");
    }

    let url;
    try {
        url = new URL(configuration.url);
    } catch {
        throw new Error("Webhook URL is invalid");
    }

    if (url.protocol !== "https:" || url.username || url.password || url.search) {
        throw new Error(
            "Webhook URLs must use HTTPS and cannot contain credentials or query parameters"
        );
    }

    const method = String(configuration.method || "POST").toUpperCase();
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        throw new Error("Webhook method is not supported");
    }

    const requestHeaders = new Headers();
    if (configuration.headers !== undefined) {
        throw new Error(
            "Webhook credentials are unavailable until tenant-scoped secret storage is defined"
        );
    }

    let body;
    if (method !== "GET" && method !== "DELETE") {
        requestHeaders.set("content-type", "application/json");
        body = JSON.stringify(
            Object.prototype.hasOwnProperty.call(configuration, "body")
                ? configuration.body
                : input
        );
        if (Buffer.byteLength(body) > MAX_WEBHOOK_REQUEST_BYTES) {
            throw new Error("Webhook request exceeded the 1 MB limit");
        }
    }

    const addresses = await resolvePublicAddresses(url.hostname);
    return sendWebhookRequest(
        url,
        method,
        Object.fromEntries(requestHeaders.entries()),
        body,
        addresses
    );
};

const retrySettings = (policy = {}) => ({
    maxAttempts: Math.min(8, Math.max(1, Number(policy.maxAttempts) || 4)),
    baseDelayMs: Math.min(30000, Math.max(1, Number(policy.baseDelayMs) || 1000)),
    maxDelayMs: Math.min(30000, Math.max(1, Number(policy.maxDelayMs) || 30000)),
    factor: Math.min(5, Math.max(1, Number(policy.factor) || 2))
});

const callWebhookWithRetry = async (configuration, input, policy) => {
    const settings = retrySettings(policy);
    let attempt = 0;
    while (attempt < settings.maxAttempts) {
        attempt++;
        const attemptStartedAt = Date.now();
        try {
            const result = await callWebhook(configuration, input);
            metrics.observe("webhook.attempt", Date.now() - attemptStartedAt);
            return { result, attempts: attempt };
        } catch (error) {
            metrics.observe("webhook.attempt", Date.now() - attemptStartedAt);
            if (!error.retryable || attempt >= settings.maxAttempts) {
                error.attempts = attempt;
                throw error;
            }
            metrics.increment("webhook.retries");
            const ceiling = Math.min(settings.maxDelayMs, settings.baseDelayMs * settings.factor ** (attempt - 1));
            await new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * ceiling)));
        }
    }
};

const getFieldValue = (value, path) => {
    if (!path) return undefined;
    return String(path).split(".").reduce(
        (current, key) => current == null ? undefined : current[key],
        value
    );
};

const evaluateCondition = (condition, input) => {
    if (!condition?.field || !condition.operator) {
        throw new Error("Condition node is missing its field or operator");
    }

    const actual = getFieldValue(input, condition.field);
    const expected = condition.value;

    switch (condition.operator) {
        case "equals":
            return String(actual ?? "") === String(expected ?? "");
        case "notEquals":
            return String(actual ?? "") !== String(expected ?? "");
        case "greaterThan":
            return Number.isFinite(Number(actual)) &&
                Number.isFinite(Number(expected)) && Number(actual) > Number(expected);
        case "lessThan":
            return Number.isFinite(Number(actual)) &&
                Number.isFinite(Number(expected)) && Number(actual) < Number(expected);
        case "contains":
            return Array.isArray(actual)
                ? actual.includes(expected)
                : typeof actual === "string" && actual.includes(String(expected ?? ""));
        case "isEmpty":
            return actual == null || actual === "" ||
                (Array.isArray(actual) && actual.length === 0);
        default:
            throw new Error("Condition operator is not supported");
    }
};

const executeNode = async (node, input, execution) => {
    const nodeType = node.data?.nodeType;

    switch (nodeType) {
        case "start":
        case "end":
            return { value: input, metadata: null };
        case "condition":
            return { value: input, metadata: null };
        case "task":
        case "email":
            {
                let value = input;
                const metadata = {};

                if (typeof node.data?.transformScript === "string" && node.data.transformScript.trim()) {
                    const transformation = await runUserTransform(node.data.transformScript, input);
                    value = transformation.result;
                    metadata.transformation = {
                        durationMs: transformation.durationMs,
                        logs: transformation.logs
                    };
                }

                if (node.data?.webhook) {
                    const { result: webhook, attempts } = await callWebhookWithRetry(
                        node.data.webhook, value, node.data.retryPolicy
                    );
                    value = {
                        ...((value && typeof value === "object" && !Array.isArray(value)) ? value : { value }),
                        lastWebhook: webhook
                    };
                    metadata.webhookStatus = webhook.status;
                    metadata.attempts = attempts;
                }

                return { value, metadata };
            }
        case "container": {
            const result = await runContainerExecution(node.data, {
                tenantId: String(execution.tenantId),
                executionId: String(execution._id)
            });
            const output = result.stdout.trim();
            let value = result.stdout;
            try {
                value = JSON.parse(output);
            } catch {
                // Plain-text output remains a valid next-step value.
            }
            return {
                value,
                metadata: {
                    containerExecution: {
                        durationMs: result.durationMs,
                        exitCode: result.exitCode,
                        stdout: result.stdout,
                        stderr: result.stderr,
                        errorCode: result.errorCode
                    }
                }
            };
        }
        default:
            throw new Error(`Unsupported node type: ${nodeType}`);
    }
};

const updateNodeExecution = async (executionId, nodeId, updates) => {
    const db = getDB();
    const fields = Object.fromEntries(
        Object.entries(updates).map(([key, value]) => [
            `nodeExecutions.$.${key}`,
            value
        ])
    );

    await db.collection("executions").updateOne(
        {
            _id: new ObjectId(executionId),
            "nodeExecutions.nodeId": nodeId
        },
        { $set: { ...fields, updatedAt: new Date() } }
    );
};

const transitionExecution = async (executionId, currentStatus, nextStatus, fields = {}) => {
    assertExecutionTransition(currentStatus, nextStatus);
    const db = getDB();
    const result = await db.collection("executions").updateOne(
        { _id: new ObjectId(executionId), status: currentStatus },
        { $set: { ...fields, status: nextStatus, updatedAt: new Date() } }
    );

    if (result.matchedCount !== 1) {
        throw new Error("Execution state changed before this transition could be saved");
    }

    return nextStatus;
};

const validateAndLoadWorkflow = async (tenantId, workflowId) => {
    if (!ObjectId.isValid(tenantId)) throw new Error("Invalid tenant ID");
    if (!ObjectId.isValid(workflowId)) throw new Error("Invalid workflow ID");

    const db = getDB();
    const workflow = await db.collection("workflows").findOne({
        _id: new ObjectId(workflowId),
        tenantId: new ObjectId(tenantId)
    });

    if (!workflow) throw new Error("Workflow not found");

    const nodes = workflow.nodes || [];
    const edges = workflow.edges || [];
    const nodeErrors = validateWorkflow(nodes);
    if (nodeErrors.length) {
        throw new Error(`Workflow node validation failed: ${nodeErrors.join(", ")}`);
    }

    const edgeErrors = validateWorkflowEdges(nodes, edges);
    if (edgeErrors.length) {
        throw new Error(`Workflow edge validation failed: ${edgeErrors.join(", ")}`);
    }

    if (detectworkflowLoops(nodes, edges)) {
        throw new Error("Workflow contains a cycle");
    }

    const reachability = validateWorkflowReachability(nodes, edges);
    if (!reachability.isValid) {
        throw new Error(
            `Workflow contains unreachable nodes: ${reachability.unreachableNodes.join(", ")}`
        );
    }

    return { workflow, nodes, edges, executionOrder: getExecutionOrder(nodes, edges) };
};

const runWorkflow = async (execution, nodes, edges, executionOrder) => {
    const db = getDB();
    const nodesById = new Map(nodes.map(node => [String(node.id), node]));
    const outgoingEdges = new Map(nodes.map(node => [String(node.id), []]));
    for (const edge of edges) {
        outgoingEdges.get(String(edge.source))?.push(edge);
    }

    const nodeRecords = new Map(
        execution.nodeExecutions.map(record => [String(record.nodeId), record])
    );
    const activeNodes = new Set();
    const startNode = nodes.find(node => node.data?.nodeType === "start");
    activeNodes.add(String(startNode.id));

    const completedNodeIds = [];
    let context = execution.input;
    let status = "pending";

    try {
        status = await transitionExecution(execution._id, status, "running", {
            startedAt: new Date(),
            error: null
        });
        await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
            executionId: execution._id, eventType: "WORKFLOW_STARTED", status: "RUNNING" });

        for (const nodeId of executionOrder) {
            const key = String(nodeId);
            const node = nodesById.get(key);
            if (!node) throw new Error(`Node not found: ${key}`);

            if (!activeNodes.has(key)) {
                await updateNodeExecution(execution._id, key, {
                    status: "skipped",
                    completedAt: new Date()
                });
                continue;
            }

            const startedAt = new Date();
            metrics.increment("workflow.steps.started");
            await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                executionId: execution._id, eventType: "STEP_STARTED", status: "RUNNING",
                data: { nodeId: key, nodeType: node.data?.nodeType } });
            await updateNodeExecution(execution._id, key, {
                status: "running",
                startedAt,
                completedAt: null,
                output: null,
                error: null,
                compensationStatus: "not_required",
                compensationError: null
            });

            try {
                const stepResult = await executeNode(node, context, execution);
                const output = stepResult.value;
                context = output;
                await updateNodeExecution(execution._id, key, {
                    status: "completed",
                    startedAt,
                    completedAt: new Date(),
                    output,
                    error: null,
                    ...(stepResult.metadata ? { metadata: stepResult.metadata } : {})
                });
                nodeRecords.get(key).output = output;
                metrics.increment("workflow.steps.completed");
                metrics.observe("workflow.step.duration", Date.now() - startedAt.getTime());
                completedNodeIds.push(key);
                await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                    executionId: execution._id, eventType: "STEP_COMPLETED", status: "COMPLETED",
                    data: { nodeId: key, nodeType: node.data?.nodeType,
                        durationMs: Date.now() - startedAt.getTime(), attempts: stepResult.metadata?.attempts || 1 } });

                const nodeEdges = outgoingEdges.get(key) || [];
                if (node.data?.nodeType === "condition") {
                    const result = evaluateCondition(node.data.condition, context);
                    const selectedHandle = result ? "true" : "false";
                    for (const edge of nodeEdges) {
                        if (edge.sourceHandle === selectedHandle) {
                            activeNodes.add(String(edge.target));
                        }
                    }
                } else {
                    for (const edge of nodeEdges) {
                        activeNodes.add(String(edge.target));
                    }
                }
            } catch (error) {
                metrics.increment("workflow.steps.failed");
                metrics.observe("workflow.step.duration", Date.now() - startedAt.getTime());
                const message = getErrorMessage(error);
                const attempts = Number(error.attempts) || 1;
                let deadLetterId = null;
                try {
                    deadLetterId = await saveDeadLetter({ execution, workflowId: execution.workflowId,
                        nodeId: key, payload: context, attempts, error: message });
                } catch (saveError) {
                    console.error("Dead letter could not be saved:", saveError.message);
                }
                await updateNodeExecution(execution._id, key, {
                    status: "failed",
                    startedAt,
                    completedAt: new Date(),
                    error: message,
                    attempts,
                    ...(deadLetterId ? { deadLetterId } : {})
                });
                await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                    executionId: execution._id, eventType: "STEP_FAILED", status: "FAILED",
                    data: { nodeId: key, attempts, error: "Step failed" } });
                throw error;
            }
        }

        const endNode = nodes.find(node => node.data?.nodeType === "end");
        if (!activeNodes.has(String(endNode.id))) {
            throw new Error("Selected workflow branch did not reach the End node");
        }

        await transitionExecution(execution._id, status, "completed", {
            completedAt: new Date(),
            error: null,
            compensationSummary: {
                attempted: 0,
                completed: 0,
                failed: 0,
                skipped: 0
            }
        });
        await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
            executionId: execution._id, eventType: "WORKFLOW_COMPLETED", status: "COMPLETED" });
    } catch (error) {
        const failureMessage = getErrorMessage(error);
        await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
            executionId: execution._id, eventType: "WORKFLOW_FAILED", status: "FAILED",
            data: { error: "Workflow failed" } });
        const compensableNodes = completedNodeIds
            .map(nodeId => nodesById.get(nodeId))
            .filter(node => node?.data?.compensation);
        const completedWebhookNodes = completedNodeIds
            .map(nodeId => nodesById.get(nodeId))
            .filter(node => node?.data?.webhook);

        if (compensableNodes.length > 0) {
            status = await transitionExecution(execution._id, status, "compensating", {
                error: failureMessage
            });

            let compensationFailures = 0;
            let compensationCompleted = 0;

            for (const node of compensableNodes.reverse()) {
                const nodeId = String(node.id);
                await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                    executionId: execution._id, eventType: "COMPENSATION_STARTED", status: "COMPENSATING",
                    data: { nodeId } });
                await updateNodeExecution(execution._id, nodeId, {
                    compensationStatus: "running",
                    compensationStartedAt: new Date(),
                    compensationError: null
                });

                try {
                    await callWebhookWithRetry(
                        node.data.compensation,
                        nodeRecords.get(nodeId)?.output,
                        node.data.retryPolicy
                    );
                    compensationCompleted++;
                    metrics.increment("compensation.completed");
                    await updateNodeExecution(execution._id, nodeId, {
                        compensationStatus: "completed",
                        compensationCompletedAt: new Date(),
                        compensationError: null
                    });
                    await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                        executionId: execution._id, eventType: "COMPENSATION_COMPLETED", status: "COMPLETED",
                        data: { nodeId } });
                } catch (compensationError) {
                    metrics.increment("compensation.failed");
                    compensationFailures++;
                    try {
                        await saveDeadLetter({ execution, workflowId: execution.workflowId, nodeId,
                            payload: nodeRecords.get(nodeId)?.output,
                            attempts: Number(compensationError.attempts) || 1,
                            error: getErrorMessage(compensationError), failureType: "compensation" });
                    } catch (saveError) {
                        console.error("Compensation dead letter could not be saved:", saveError.message);
                    }
                    await updateNodeExecution(execution._id, nodeId, {
                        compensationStatus: "failed",
                        compensationCompletedAt: new Date(),
                        compensationError: getErrorMessage(compensationError)
                    });
                    await publishTrace({ tenantId: execution.tenantId, workflowId: execution.workflowId,
                        executionId: execution._id, eventType: "COMPENSATION_FAILED", status: "FAILED",
                        data: { nodeId, error: "Compensation failed" } });
                }
            }

            const uncompensatedSideEffects = completedWebhookNodes.some(
                node => !node.data?.compensation
            );
            const rolledBack = compensationFailures === 0 && !uncompensatedSideEffects;
            status = await transitionExecution(
                execution._id,
                status,
                rolledBack ? "rolled_back" : "failed",
                {
                    error: failureMessage,
                    completedAt: new Date(),
                    compensationSummary: {
                        attempted: compensableNodes.length,
                        completed: compensationCompleted,
                        failed: compensationFailures,
                        skipped: completedWebhookNodes.length - compensableNodes.length
                    }
                }
            );
        } else {
            await transitionExecution(execution._id, status, "failed", {
                error: failureMessage,
                completedAt: new Date(),
                compensationSummary: {
                    attempted: 0,
                    completed: 0,
                    failed: 0,
                    skipped: completedWebhookNodes.length
                }
            });
        }

        // Persist the failed or rolled-back execution before returning the error to the caller.
        await db.collection("executions").updateOne(
            { _id: execution._id },
            { $set: { updatedAt: new Date() } }
        );
        throw new Error(failureMessage);
    }
};

const createExecution = async ({ tenantId, workflowId, input = {}, triggerEventId }) => {
    const db = getDB();
    const { nodes, edges, executionOrder } = await validateAndLoadWorkflow(
        tenantId,
        workflowId
    );

    if (triggerEventId) {
        const existing = await db.collection("executions").findOne({
            tenantId: new ObjectId(tenantId),
            triggerEventId: String(triggerEventId)
        });
        if (existing) return existing;
    }

    const execution = createExecutionDocument({
        tenantId,
        workflowId,
        input,
        triggerEventId
    });
    execution.nodeExecutions = executionOrder.map(nodeId => ({
        nodeId: String(nodeId),
        status: "pending",
        startedAt: null,
        completedAt: null,
        output: null,
        error: null,
        compensationStatus: "not_required",
        compensationError: null
    }));

    const capacity = await reserveExecutionCapacity(tenantId, execution._id);

    try {
        await db.collection("executions").insertOne(execution);
    } catch (error) {
        await capacity.cancel();
        if (error.code === 11000 && triggerEventId) {
            const existing = await db.collection("executions").findOne({
                tenantId: new ObjectId(tenantId),
                triggerEventId: String(triggerEventId)
            });
            if (existing) return existing;
        }
        throw error;
    }

    const executionStartedAt = Date.now();
    metrics.increment("executions.started");
    try {
        await runWorkflow(execution, nodes, edges, executionOrder);
        metrics.increment("executions.completed");
    } catch (error) {
        metrics.increment("executions.failed");
        throw error;
    } finally {
        metrics.observe("execution.duration", Date.now() - executionStartedAt);
        await capacity.finish();
    }
    return db.collection("executions").findOne({ _id: execution._id });
};

const getTenantExecutions = async (tenantId) => {
    const db = getDB();
    if (!ObjectId.isValid(tenantId)) throw new Error("Invalid tenant ID");

    return db.collection("executions")
        .find({ tenantId: new ObjectId(tenantId) })
        .sort({ createdAt: -1 })
        .toArray();
};

module.exports = { createExecution, getTenantExecutions };
