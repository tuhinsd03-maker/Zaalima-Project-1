const {
    createWorkflow,
    getTenantWorkflows
} = require("../services/workflowServices");

const { ObjectId } = require("mongodb");

const createWorkflowController = async (req, res) => {
    try {
        const { tenantId, name, description } = req.body;

        const workflow = await createWorkflow({
            tenantId,
            name,
            description
        });

        res.status(201).json({
            message: "Workflow created successfully",
            workflow
        });

    } catch (error) {
        res.status(
            error.message === "Tenant not found" ? 404 : 400
        ).json({
            message: error.message
        });
    }
};

const getTenantWorkflowsController = async (req, res) => {
    try {
        const { tenantId } = req.params;

        if (!ObjectId.isValid(tenantId)) {
            return res.status(400).json({
                message: "Invalid tenant ID"
            });
        }

        const workflows = await getTenantWorkflows(tenantId);

        res.status(200).json({
            message: "Workflows retrieved successfully",
            count: workflows.length,
            workflows
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve workflows",
            error: error.message
        });
    }
};

module.exports = {
    createWorkflowController,
    getTenantWorkflowsController
};