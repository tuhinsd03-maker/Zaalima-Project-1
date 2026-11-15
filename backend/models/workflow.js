const { ObjectId } = require("mongodb");

const createWorkflowDocument = ({ tenantId, name, description }) => {
    if (!tenantId || !ObjectId.isValid(tenantId)) {
        throw new Error("A valid tenant ID is required");
    }

    if (!name || typeof name !== "string" || !name.trim()) {
        throw new Error("Workflow name is required");
    }

    return {
        _id: new ObjectId(),
        tenantId: new ObjectId(tenantId),
        name: name.trim(),
        description: description?.trim() || "",
        status: "draft",
        createdAt: new Date(),
        updatedAt: new Date()
    };
};

module.exports = { createWorkflowDocument };