
const { getDB } = require("../config/db");
const { ObjectId } = require("mongodb");
const { createExecutionDocument } = require("../models/execution");

const createExecution = async ({
    tenantId,
    workflowId,
    input = {}
}) => {
    const db = getDB();

    if (!ObjectId.isValid(tenantId)) {
        throw new Error("Invalid tenant ID");
    }

    if (!ObjectId.isValid(workflowId)) {
        throw new Error("Invalid workflow ID");
    }

    const workflow = await db.collection("workflows").findOne({
        _id: new ObjectId(workflowId),
        tenantId: new ObjectId(tenantId)
    });

    if (!workflow) {
        throw new Error("Workflow not found");
    }

    const execution = createExecutionDocument({
        tenantId,
        workflowId,
        input
    });

    await db.collection("executions").insertOne(execution);

    return execution;
};

const getTenantExecutions = async (tenantId) => {
    const db = getDB();

    if (!ObjectId.isValid(tenantId)) {
        throw new Error("Invalid tenant ID");
    }

    return await db.collection("executions")
        .find({ tenantId: new ObjectId(tenantId) })
        .sort({ createdAt: -1 })
        .toArray();
};

module.exports = {
    createExecution,
    getTenantExecutions
};
