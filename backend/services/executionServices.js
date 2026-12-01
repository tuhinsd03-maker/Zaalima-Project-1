const { getDB } = require("../config/db");
const { ObjectId } = require("mongodb");
const { createExecutionDocument } = require("../models/execution");

const {
    validateWorkflow,
    validateWorkflowEdges,
    validateWorkflowReachability
} = require("../utils/dagValidation");

const {
    detectworkflowLoops
 } = require("../utils/detectworkflowLoops");

 const {
    getExecutionOrder
} = require("../utils/executeWorkflow");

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
    console.log("FOUND WORKFLOW:", workflow);
    console.log("WORKFLOW NODES:", workflow?.nodes);

    if (!workflow) {
        throw new Error("Workflow not found");
    }

    const nodes = workflow.nodes || [];
    const edges = workflow.edges || [];

    const nodeErrors = validateWorkflow(nodes);
    console.log("Workflow ID:", workflow._id);
    console.log("Workflow nodes:", JSON.stringify(nodes, null, 2));

    if (nodeErrors.length > 0) {
        throw new Error(
         `Workflow node validation failed: ${nodeErrors.join(", ")}`
        );
    }

    const edgeErrors = validateWorkflowEdges(nodes, edges);

    if (edgeErrors.length > 0) {
       throw new Error(
        `Workflow edge validation failed: ${edgeErrors.join(", ")}`
        );
    }

    if (detectworkflowLoops(nodes, edges)) {
       throw new Error("Workflow contains a cycle");
    }

    const reachabilityErrors = validateWorkflowReachability(
       nodes,
       edges
    );

    if (!reachabilityErrors.isValid) {
        throw new Error(
         `Workflow contains unreachable nodes: ${reachabilityErrors.unreachableNodes.join(", ")}`
        );
    }
    
    const executionOrder = getExecutionOrder(nodes, edges);
    console.log("DAG Execution Order:", executionOrder);

    const execution = createExecutionDocument({
        tenantId,
        workflowId,
        input
    });

    execution.nodeExecutions = executionOrder.map(nodeId => ({ 
        nodeId,
        status: "pending",
        startedAt: null,
        completedAt: null,
        output: null,
        error: null
    }));

    await db.collection("executions").insertOne(execution);

    await runWorkflow(
    execution,
    nodes,
    executionOrder
);

    const updatedExecution = await db.collection("executions").findOne({
    _id: execution._id
    });

    return updatedExecution;
};

const executeNode = async (node, input) => {
    const nodeType = node.data?.nodeType;

    switch (nodeType) {
        case "start":
            return {
                message: "Workflow started",
                input
            };

        case "task":
            return {
                message: node.data?.label || "Task completed",
                input
            };

        case "end":
            return {
                message: "Workflow completed",
                input
            };

        default:
            throw new Error(
                `Unsupported node type: ${nodeType}`
            );
    }
};

const updateNodeExecution = async (
    executionId,
    nodeId,
    updates
) => {
    const db = getDB();

    await db.collection("executions").updateOne(
        {
            _id: new ObjectId(executionId),
            "nodeExecutions.nodeId": nodeId
        },
        {
            $set: {
                "nodeExecutions.$.status": updates.status,
                "nodeExecutions.$.startedAt": updates.startedAt,
                "nodeExecutions.$.completedAt": updates.completedAt,
                "nodeExecutions.$.output": updates.output,
                "nodeExecutions.$.error": updates.error,
                updatedAt: new Date()
            }
        }
    );
};

const runWorkflow = async (execution, nodes, executionOrder) => {
    const db = getDB();
    console.log("RUN WORKFLOW STARTED");

    try {
        await db.collection("executions").updateOne(
            { _id: execution._id },
            {
                $set: {
                    status: "running",
                    startedAt: new Date(),
                    updatedAt: new Date()
                }
            }
        );

        for (const nodeId of executionOrder) {
            const node = nodes.find(
                item => String(item.id) === String(nodeId)
            );

            if (!node) {
                throw new Error(`Node not found: ${nodeId}`);
            }

            const startedAt = new Date();

            await updateNodeExecution(
                execution._id,
                nodeId,
                {
                    status: "running",
                    startedAt,
                    completedAt: null,
                    output: null,
                    error: null
                }
            );
            console.log("EXECUTING NODE:", nodeId);
            const output = await executeNode(node, execution.input);

            await updateNodeExecution(
                execution._id,
                nodeId,
                {
                    status: "completed",
                    startedAt,
                    completedAt: new Date(),
                    output,
                    error: null
                }
            );
        }
         console.log("ALL NODES EXECUTED");

        await db.collection("executions").updateOne(
            { _id: execution._id },
            {
                $set: {
                    status: "completed",
                    completedAt: new Date(),
                    updatedAt: new Date()
                }
            }
        );

    } catch (error) {
        await db.collection("executions").updateOne(
            { _id: execution._id },
            {
                $set: {
                    status: "failed",
                    error: error.message,
                    completedAt: new Date(),
                    updatedAt: new Date()
                }
            }
        );

        throw error;
    }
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
