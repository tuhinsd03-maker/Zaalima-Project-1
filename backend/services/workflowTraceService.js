const { randomUUID } = require("node:crypto");
const { getDB } = require("../config/db");

const publishTrace = async ({ tenantId, workflowId, executionId, eventType, status, data = {} }) => {
    try {
        await getDB().collection("workflowEvents").insertOne({
            eventId: randomUUID(),
            tenantId: String(tenantId),
            workflowId: String(workflowId),
            executionId: String(executionId),
            eventType,
            status,
            timestamp: new Date().toISOString(),
            data,
            triggerStatus: "TRACE"
        });
    } catch (error) {
        // Trace delivery must not change execution results.
        console.warn("Workflow trace could not be persisted:", error.message);
    }
};

module.exports = { publishTrace };
