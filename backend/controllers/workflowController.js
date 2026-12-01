const {
    createWorkflow,
    getTenantWorkflows,
    validateWorkflowReachability
} = require("../services/workflowServices");

const { ObjectId } = require("mongodb");

const {
    validateWorkflow,
    validateWorkflowEdges,
} = require("../utils/dagValidation");

const {
        detectworkflowLoops
} = require("../utils/detectworkflowLoops");

const createWorkflowController = async (req, res) => {
    try {
        const { name, description, nodes = [], edges = [] } = req.body;

        const nodeErrors = validateWorkflow(nodes);

        if (nodeErrors.length > 0) {
            return res.status(400).json({
                message: "Workflow node validation failed",
                errors: nodeErrors
            });
        }
        const edgeErrors = validateWorkflowEdges(nodes, edges);

        if (edgeErrors.length > 0) {
            return res.status(400).json({
                message: "Workflow edge validation failed",
                errors: edgeErrors
            });
        }

        if (detectworkflowLoops(nodes, edges)) {
            return res.status(400).json({
                message: "Workflow contains a cycle",
                errors: ["Circular connections are not allowed"]
            });
        }

        const reachabilityResult = validateWorkflowReachability(
           nodes,
           edges
           );

        if (!reachabilityResult.isValid) {
            return res.status(400).json({
                message: "Workflow reachability validation failed",
                errors: reachabilityResult.unreachableNodes
                });
        }

        const workflow = await createWorkflow({
            tenantId: req.tenant._id,
            name,
            description,
            nodes,
            edges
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
        const tenantId = req.tenant._id.toString();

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