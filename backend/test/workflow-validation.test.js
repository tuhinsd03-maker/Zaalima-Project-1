const test = require("node:test");
const assert = require("node:assert/strict");
const {
    validateWorkflow,
    validateWorkflowEdges,
    validateWorkflowReachability
} = require("../utils/dagValidation");
const { detectworkflowLoops } = require("../utils/detectworkflowLoops");

const node = (id, nodeType) => ({
    id,
    type: "custom",
    position: { x: 0, y: 0 },
    data: { label: id, nodeType }
});
const edge = (id, source, target) => ({ id, source, target });
const linear = () => ({
    nodes: [node("start", "start"), node("task", "task"), node("end", "end")],
    edges: [edge("a", "start", "task"), edge("b", "task", "end")]
});

test("accepts a well-formed workflow", () => {
    const { nodes } = linear();
    assert.deepEqual(validateWorkflow(nodes), []);
});

test("rejects empty and non-array node collections", () => {
    assert.deepEqual(validateWorkflow([]), ["Workflow must contain at least one node"]);
    assert.deepEqual(validateWorkflow(null), ["Workflow must contain at least one node"]);
});

test("reports duplicate node IDs and invalid node fields", () => {
    const { nodes } = linear();
    nodes[1].id = "start";
    nodes[1].data.label = " ";
    nodes[1].position.x = Number.NaN;
    const errors = validateWorkflow(nodes);
    assert.ok(errors.some(message => message.includes("Duplicate node ID")));
    assert.ok(errors.some(message => message.includes("valid label")));
    assert.ok(errors.some(message => message.includes("valid position")));
});

test("requires exactly one start and one end node", () => {
    const { nodes } = linear();
    nodes.pop();
    assert.ok(validateWorkflow(nodes).includes("Workflow must contain exactly one End node"));
});

test("rejects edges with missing endpoints, self-links, and duplicate IDs", () => {
    const { nodes } = linear();
    const errors = validateWorkflowEdges(nodes, [
        edge("same", "missing", "task"),
        edge("same", "task", "task"),
        edge("end-out", "end", "task"),
        edge("start-in", "task", "start")
    ]);
    assert.ok(errors.some(message => message.includes("Duplicate edge ID")));
    assert.ok(errors.some(message => message.includes("invalid source")));
    assert.ok(errors.some(message => message.includes("cannot connect a node to itself")));
    assert.ok(errors.includes("End node cannot have outgoing connections"));
    assert.ok(errors.includes("Start node cannot have incoming connections"));
});

test("rejects non-array edge collections", () => {
    assert.deepEqual(validateWorkflowEdges([], null), ["Workflow edges must be an array"]);
});

test("accepts a connected start-to-end graph", () => {
    const { nodes, edges } = linear();
    assert.deepEqual(validateWorkflowReachability(nodes, edges), {
        isValid: true,
        unreachableNodes: []
    });
});

test("reports nodes disconnected from the start and end", () => {
    const { nodes, edges } = linear();
    nodes.splice(1, 0, node("orphan", "task"));
    const result = validateWorkflowReachability(nodes, edges);
    assert.equal(result.isValid, false);
    assert.ok(result.unreachableNodes.some(message => message.includes("orphan")));
});

test("detects self-cycles and longer directed cycles", () => {
    assert.equal(detectworkflowLoops([node("a", "task")], [edge("loop", "a", "a")]), true);
    const nodes = [node("a", "task"), node("b", "task"), node("c", "task")];
    assert.equal(detectworkflowLoops(nodes, [
        edge("ab", "a", "b"), edge("bc", "b", "c"), edge("ca", "c", "a")
    ]), true);
});

test("does not report a cycle for a DAG with branches and joins", () => {
    const nodes = ["start", "left", "right", "end"].map((id, index) =>
        node(id, index === 0 ? "start" : index === 3 ? "end" : "task"));
    const edges = [edge("sl", "start", "left"), edge("sr", "start", "right"),
        edge("le", "left", "end"), edge("re", "right", "end")];
    assert.equal(detectworkflowLoops(nodes, edges), false);
});
