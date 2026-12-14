const {
    createExecution,
    getTenantExecutions
} = require("../services/executionServices");

const createExecutionController = async (req, res) => {
    try {
        const { workflowId, input } = req.body;

        const execution = await createExecution({
            tenantId: req.tenant._id,
            workflowId,
            input
        });

        res.status(201).json({
            message: "Workflow execution created successfully",
            execution
        });

    } catch (error) {
        const statusCode = error.code === "TENANT_QUOTA_EXCEEDED" ? 429 :
            error.message === "Workflow not found" ? 404 : 400;

        res.status(statusCode).json({
            message: "Failed to create workflow execution",
            error: error.message
        });
    }
};

const getTenantExecutionsController = async (req, res) => {
    try {
        const tenantId = req.tenant._id.toString();

        const executions = await getTenantExecutions(tenantId);

        res.status(200).json({
            message: "Executions retrieved successfully",
            count: executions.length,
            executions
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve executions",
            error: error.message
        });
    }
};

module.exports = {
    createExecutionController,
    getTenantExecutionsController
};
