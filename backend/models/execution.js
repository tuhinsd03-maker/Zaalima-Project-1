const { ObjectId } =  require("mongodb");

const createExecutionDocument = ({
    tenantId,
    workflowId,
    input = {}
}) => {
    if(!tenantId || !ObjectId.isValid(tenantId)) {
        throw new Error("A valid tenant ID is required");
    }

    if (!workflowId || !ObjectId.isValid(workflowId)) {
        throw new Error("A valid workflow ID is required");
    }

    return {
        _id: new ObjectId(),
        tenantId: new ObjectId(tenantId),
        workflowId: new ObjectId(workflowId),

        status: "pending",

        input,
        nodeExecutions: [],

        startedAt: null,
        completedAt: null,

        createdAt: new Date(),
        updatedAt: new Date()
    };
};

module.exports = {
    createExecutionDocument
};