const validateWorkflow = (nodes) => {
    const errors = [];

    if (!Array.isArray(nodes) || nodes.length === 0) {
        return ["Workflow must contain at least one node"];
    }

    const allowedNodeTypes = [
        "start",
        "task",
        "email",
        "container",
        "condition",
        "end"
    ];

    const nodeIds = new Set();

    let startCount = 0;
    let endCount = 0;

    nodes.forEach((node, index) => {

        if (!node || typeof node !== "object") {
            errors.push(`Node at position ${index} is invalid`);
            return;
        }

        if (!node.id || typeof node.id !== "string") {
            errors.push(`Node at position ${index} must have a valid ID`);
        } else if (nodeIds.has(node.id)) {
            errors.push(`Duplicate node ID: ${node.id}`);
        } else {
            nodeIds.add(node.id);
        }

        if (node.type !== "custom") {
            errors.push(`Node ${node.id || index} must have type 'custom'`);
        }

        if (!node.data || typeof node.data !== "object") {
            errors.push(`Node ${node.id || index} must contain data`);
            return;
        }

        const { label, nodeType } = node.data;

        if (!label || typeof label !== "string" || !label.trim()) {
            errors.push(`Node ${node.id || index} must have a valid label`);
        }

        if (!allowedNodeTypes.includes(nodeType)) {
            errors.push(`Node ${node.id || index} has an invalid nodeType`);
        }

        if (nodeType === "container") {
            if (typeof node.data.image !== "string" || !node.data.image.trim()) {
                errors.push(`Container node ${node.id || index} needs an image`);
            }
            let command = node.data.command;
            if (command === undefined && typeof node.data.commandJson === "string") {
                try {
                    command = JSON.parse(node.data.commandJson);
                } catch {
                    command = null;
                }
            }
            if (!Array.isArray(command) || command.length < 1 ||
                command.length > 32 || !command.every(part => typeof part === "string")) {
                errors.push(`Container node ${node.id || index} needs a command array`);
            }
        }

        if (nodeType === "start") startCount++;
        if (nodeType === "end") endCount++;

        if (
            !node.position ||
            !Number.isFinite(node.position.x) ||
            !Number.isFinite(node.position.y)
        ) {
            errors.push(`Node ${node.id || index} must have a valid position`);
        }
    });

    if (startCount !== 1) {
        errors.push("Workflow must contain exactly one Start node");
    }

    if (endCount !== 1) {
        errors.push("Workflow must contain exactly one End node");
    }

    return errors;
};

const validateWorkflowReachability = (nodes, edges) => {
    const errors = [];

    const adjacencyList = new Map();
    const reverseAdjacencyList = new Map();

    nodes.forEach(node => {
        adjacencyList.set(node.id, []);
        reverseAdjacencyList.set(node.id, []);
    });

    edges.forEach(edge => {
        if (
            adjacencyList.has(edge.source) &&
            adjacencyList.has(edge.target)
        ) {
            adjacencyList.get(edge.source).push(edge.target);
            reverseAdjacencyList.get(edge.target).push(edge.source);
        }
    });

    const startNode = nodes.find(
        node => node.data.nodeType === "start"
    );

    const endNode = nodes.find(
        node => node.data.nodeType === "end"
    );

    if (!startNode || !endNode) {
        return {
        isValid: false,
        unreachableNodes: ["Start or End node is missing"]
        };
    }

    const traverse = (startId, graph) => {
        const visited = new Set();
        const stack = [startId];

        while (stack.length > 0) {
            const current = stack.pop();

            if (visited.has(current)) continue;

            visited.add(current);

            for (const neighbour of graph.get(current) || []) {
                if (!visited.has(neighbour)) {
                    stack.push(neighbour);
                }
            }
        }

        return visited;
    };

    const reachableFromStart = traverse(
        startNode.id,
        adjacencyList
    );

    const canReachEnd = traverse(
        endNode.id,
        reverseAdjacencyList
    );

    nodes.forEach(node => {
        if (!reachableFromStart.has(node.id)) {
            errors.push(
                `Node ${node.id} is not reachable from Start`
            );
        }

        if (!canReachEnd.has(node.id)) {
            errors.push(
                `Node ${node.id} cannot reach End`
            );
        }
    });

    return {
    isValid: errors.length === 0,
    unreachableNodes: errors
    };
};


const validateWorkflowEdges = (nodes, edges) => {
    const errors = [];

    if (!Array.isArray(edges)) {
        return ["Workflow edges must be an array"];
    }

    const nodeMap = new Map(nodes.map(node => [node.id, node]));
    const edgeIds = new Set();

    edges.forEach((edge, index) => {
        if (!edge || typeof edge !== "object") {
            errors.push(`Edge at position ${index} is invalid`);
            return;
        }

        if (!edge.id || typeof edge.id !== "string") {
            errors.push(`Edge at position ${index} must have a valid ID`);
        } else if (edgeIds.has(edge.id)) {
            errors.push(`Duplicate edge ID: ${edge.id}`);
        } else {
            edgeIds.add(edge.id);
        }

        if (!nodeMap.has(edge.source)) {
            errors.push(`Edge ${edge.id || index} has an invalid source`);
        }

        if (!nodeMap.has(edge.target)) {
            errors.push(`Edge ${edge.id || index} has an invalid target`);
        }

        if (edge.source === edge.target) {
            errors.push(`Edge ${edge.id || index} cannot connect a node to itself`);
        }

        const sourceNode = nodeMap.get(edge.source);
        const targetNode = nodeMap.get(edge.target);

        if (sourceNode?.data?.nodeType === "end") {
            errors.push("End node cannot have outgoing connections");
        }

        if (targetNode?.data?.nodeType === "start") {
            errors.push("Start node cannot have incoming connections");
        }
    });

    return errors;
};

module.exports = { validateWorkflow, validateWorkflowEdges, validateWorkflowReachability };
