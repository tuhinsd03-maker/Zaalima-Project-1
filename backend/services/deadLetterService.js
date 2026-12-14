const { getDB } = require("../config/db");
const metrics = require("./metricsService");

const saveDeadLetter = async ({ execution, workflowId, nodeId, payload, attempts, error, failureType = "step" }) => {
    const record = {
        tenantId: execution.tenantId,
        workflowId: execution.workflowId,
        executionId: execution._id,
        nodeId: String(nodeId),
        failureType,
        payload,
        attempts,
        lastError: String(error || "Workflow step failed").slice(0, 500),
        status: "pending_review",
        failedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date()
    };
    const result = await getDB().collection("deadLetters").insertOne(record);
    metrics.increment("dead_letters.created");
    return result.insertedId;
};

module.exports = { saveDeadLetter };
