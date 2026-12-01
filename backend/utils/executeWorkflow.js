const getExecutionOrder = (nodes, edges) => {
    const adjacencyList = new Map();
    const inDegree = new Map();

    nodes.forEach(node => {
        adjacencyList.set(node.id, []);
        inDegree.set(node.id, 0);
    });

    edges.forEach(edge => {
        adjacencyList.get(edge.source).push(edge.target);

        inDegree.set(
            edge.target,
            inDegree.get(edge.target) + 1
        );
    });

    const queue = [];

    nodes.forEach(node => {
        if (inDegree.get(node.id) === 0) {
            queue.push(node.id);
        }
    });

    const executionOrder = [];

    while (queue.length > 0) {
        const currentNodeId = queue.shift();

        executionOrder.push(currentNodeId);

        for (const neighbour of adjacencyList.get(currentNodeId)) {
            inDegree.set(
                neighbour,
                inDegree.get(neighbour) - 1
            );

            if (inDegree.get(neighbour) === 0) {
                queue.push(neighbour);
            }
        }
    }

    if (executionOrder.length !== nodes.length) {
        throw new Error("Workflow contains a cycle");
    }

    return executionOrder;
};

module.exports = {
    getExecutionOrder
};
