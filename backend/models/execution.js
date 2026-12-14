const { ObjectId } =  require("mongodb");

const createExecutionDocument = ({
    tenantId,
    workflowId,
    input = {},
    triggerEventId
}) => {
    if(!tenantId || !ObjectId.isValid(tenantId)) {
        throw new Error("A valid tenant ID is required");
    }

    if (!workflowId || !ObjectId.isValid(workflowId)) {
        throw new Error("A valid workflow ID is required");
    }

    const execution = {
        _id: new ObjectId(),
        tenantId: new ObjectId(tenantId),
        workflowId: new ObjectId(workflowId),

        status: "pending",

        input,
        nodeExecutions: [],
        error: null,
        compensationSummary: null,

        startedAt: null,
        completedAt: null,

        createdAt: new Date(),
        updatedAt: new Date()
    };

    if (triggerEventId) {
        execution.triggerEventId = String(triggerEventId);
    }

    return execution;
};

module.exports = {
    createExecutionDocument
};
