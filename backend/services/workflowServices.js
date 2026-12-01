const { getDB } = require("../config/db");
const { createWorkflowDocument } = require("../models/workflow");
const { ObjectId } = require("mongodb");

const createWorkflow = async (workflowData) => {
    const db = getDB();

    const workflow = createWorkflowDocument(workflowData);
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

const validateWorkflowReachability = (nodes, edges) => {
    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
        throw new Error("Nodes and edges must be arrays");
    }

    const nodeIds = new Set(nodes.map(node => String(node.id)));

    const startNode = nodes.find(
    node => node.data?.nodeType === "start"
);

    if (!startNode) {
      throw new Error("Start node not found");
    }

    const startNodeId = String(startNode.id);

    const adjacencyList = new Map();

    nodes.forEach(node => {
        adjacencyList.set(String(node.id), []);
    });

    edges.forEach(edge => {
        const source = String(edge.source);
        const target = String(edge.target);

        if (!nodeIds.has(source) || !nodeIds.has(target)) {
            throw new Error("Edge contains an invalid node reference");
        }

        adjacencyList.get(source).push(target);
    });

    const visited = new Set();
    const queue = [String(startNodeId)];

    while (queue.length > 0) {
        const currentNode = queue.shift();

        if (visited.has(currentNode)) continue;

        visited.add(currentNode);

        adjacencyList.get(currentNode).forEach(nextNode => {
            if (!visited.has(nextNode)) {
                queue.push(nextNode);
            }
        });
    }

    const unreachableNodes = nodes
        .filter(node => !visited.has(String(node.id)))
        .map(node => node.id);

    return {
        isValid: unreachableNodes.length === 0,
        unreachableNodes
    };
};

module.exports = {
    createWorkflow,
    getTenantWorkflows,
    validateWorkflowReachability
};