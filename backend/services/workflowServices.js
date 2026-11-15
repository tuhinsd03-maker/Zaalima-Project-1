const { getDB } = require("../config/db");
const { createWorkflowDocument } = require("../models/workflow");
const { ObjectId } = require("mongodb");

const createWorkflow = async (workflowData) => {
    const db = getDB();

    const workflow = createWorkflowDocument(workflowData);

    // Verify that the tenant exists
    const tenant = await db.collection("tenants").findOne({
        _id: workflow.tenantId
    });

    if (!tenant) {
        throw new Error("Tenant not found");
    }

    const result = await db.collection("workflows").insertOne(workflow);

    return {
        ...workflow,
        _id: result.insertedId
    };
};

const getTenantWorkflows = async (tenantId) => {
    const db = getDB();

    if (!ObjectId.isValid(tenantId)) {
        throw new Error("Invalid tenant ID");
    }

    return await db.collection("workflows")
        .find({ tenantId: new ObjectId(tenantId) })
        .sort({ createdAt: -1 })
        .toArray();
};

module.exports = {
    createWorkflow,
    getTenantWorkflows
};