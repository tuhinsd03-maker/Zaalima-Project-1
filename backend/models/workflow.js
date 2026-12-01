const { ObjectId } = require("mongodb");

const createWorkflowDocument = ({ tenantId, name, description, nodes = [], edges = [] }) => {
    if (!tenantId || !ObjectId.isValid(tenantId)) {
        throw new Error("A valid tenant ID is required");
    }

    if (!name || typeof name !== "string" || !name.trim()) {
        throw new Error("Workflow name is required");
    }

    if (!Array.isArray(nodes)) {
        throw new Error("Workflow nodes must be an array");
    }

    if (!Array.isArray(edges)) {
        throw new Error("Workflow edges must be an array");
    }

    return {
        _id: new ObjectId(),
        tenantId: new ObjectId(tenantId),
        name: name.trim(),
        description: description?.trim() || "",
        nodes,
        edges,
        status: "draft",
        createdAt: new Date(),
        updatedAt: new Date()
    };
};

module.exports = { createWorkflowDocument };