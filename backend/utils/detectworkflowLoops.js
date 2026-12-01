const detectworkflowLoops = (nodes, edges) => {

    const adjacencyList = {};

    nodes.forEach((node) => {
        adjacencyList[node.id] = [];
    });

    edges.forEach((edge) => {
        if (adjacencyList[edge.source]) {
            adjacencyList[edge.source].push(edge.target);
        }
    });

    const visited = new Set();
    const recursionStack = new Set();

    const hasCycle = (nodeId) => {

        visited.add(nodeId);
        recursionStack.add(nodeId);

        for (const neighbour of adjacencyList[nodeId]) {

            if (!visited.has(neighbour)) {
                if (hasCycle(neighbour)) {
                    return true;
                }
            } 
            else if (recursionStack.has(neighbour)) {
                return true;
            }
        }

        recursionStack.delete(nodeId);

        return false;
    };

    for (const node of nodes) {

        if (!visited.has(node.id)) {
            if (hasCycle(node.id)) {
                return true;
            }
        }
    }

    return false;
};

module.exports = { detectworkflowLoops };
