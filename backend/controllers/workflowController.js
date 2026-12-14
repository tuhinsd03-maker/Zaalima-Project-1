const {
    createWorkflow,
    updateWorkflow,
    getTenantWorkflows,
    validateWorkflowReachability
} = require("../services/workflowServices");

const { ObjectId } = require("mongodb");
const { randomUUID } = require("node:crypto");
const { getDB } = require("../config/db");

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
        res.status(error.code === "TENANT_QUOTA_EXCEEDED" ? 429 :
            error.message === "Tenant not found" ? 404 : 400).json({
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

const updateWorkflowController = async (req, res) => {
    try {
        const { nodes = [], edges = [] } = req.body;
        const nodeErrors = validateWorkflow(nodes);
        if (nodeErrors.length) return res.status(400).json({ message: "Workflow node validation failed", errors: nodeErrors });
        const edgeErrors = validateWorkflowEdges(nodes, edges);
        if (edgeErrors.length) return res.status(400).json({ message: "Workflow edge validation failed", errors: edgeErrors });
        if (detectworkflowLoops(nodes, edges)) return res.status(400).json({ message: "Workflow contains a cycle" });
        const reachability = validateWorkflowReachability(nodes, edges);
        if (!reachability.isValid) return res.status(400).json({ message: "Workflow reachability validation failed", errors: reachability.unreachableNodes });

        const workflow = await updateWorkflow({
            tenantId: req.tenant._id,
            workflowId: req.params.workflowId,
            name: req.body.name,
            description: req.body.description,
            nodes,
            edges
        });
        res.json({ message: "Workflow updated successfully", workflow });
    } catch (error) {
        res.status(error.message === "Workflow not found" ? 404 : 400).json({ message: error.message });
    }
};

const triggerWorkflowEventController = async (req, res) => {
    if (!ObjectId.isValid(req.params.workflowId)) {
        return res.status(400).json({ message: "Invalid workflow ID" });
    }
    const input = req.body?.input ?? {};
    let inputSize;
    try {
        inputSize = Buffer.byteLength(JSON.stringify(input));
    } catch {
        return res.status(400).json({ message: "Event input must be JSON serializable" });
    }
    if (!input || typeof input !== "object" || Array.isArray(input) || inputSize > 64 * 1024) {
        return res.status(400).json({ message: "Event input must be a JSON object no larger than 64 KB" });
    }

    try {
        const db = getDB();
        const workflowId = new ObjectId(req.params.workflowId);
        const workflow = await db.collection("workflows").findOne({
            _id: workflowId,
            tenantId: req.tenant._id
        }, { projection: { _id: 1 } });
        if (!workflow) return res.status(404).json({ message: "Workflow not found" });

        const event = {
            eventId: randomUUID(),
            tenantId: req.tenant._id.toString(),
            workflowId: workflowId.toString(),
            input,
            triggerStatus: "PENDING",
            createdAt: new Date()
        };
        const result = await db.collection(process.env.WORKFLOW_EVENTS_COLLECTION || "workflowEvents")
            .insertOne(event);
        res.status(202).json({ message: "Workflow event accepted", eventId: result.insertedId.toString(), status: "PENDING" });
    } catch (error) {
        console.error("Workflow event could not be accepted:", error.message);
        res.status(500).json({ message: "Workflow event could not be accepted" });
    }
};

module.exports = {
    createWorkflowController,
    updateWorkflowController,
    triggerWorkflowEventController,
    getTenantWorkflowsController
};
