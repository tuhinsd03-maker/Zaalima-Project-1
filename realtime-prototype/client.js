
const WebSocket = require("ws");

const client = new WebSocket("ws://localhost:8080");

const events = [
    {
        eventId: "event-001",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-001",
        eventType: "WORKFLOW_STARTED",
        status: "RUNNING",
        data: { message: "Workflow execution started" }
    },
    {
        eventId: "event-002",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-001",
        eventType: "WORKFLOW_COMPLETED",
        status: "COMPLETED",
        data: { message: "Workflow completed successfully" }
    },
    {
        eventId: "event-003",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-002",
        eventType: "WORKFLOW_FAILED",
        status: "FAILED",
        data: { message: "Workflow execution failed" }
    },
    {
        eventId: "event-004",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-003",
        eventType: "STEP_STARTED",
        status: "RUNNING",
        data: { message: "Workflow step started" }
    },
    {
        eventId: "event-005",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-003",
        eventType: "STEP_COMPLETED",
        status: "COMPLETED",
        data: { message: "Workflow step completed" }
    },
    {
        eventId: "event-006",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-003",
        eventType: "STEP_FAILED",
        status: "FAILED",
        data: { message: "Workflow step failed" }
    },
    {
        eventId: "event-007",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-004",
        eventType: "COMPENSATION_STARTED",
        status: "COMPENSATING",
        data: { message: "Compensation started" }
    },
    {
        eventId: "event-008",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-004",
        eventType: "COMPENSATION_COMPLETED",
        status: "ROLLED_BACK",
        data: { message: "Compensation completed" }
    },
    {
        eventId: "event-009",
        tenantId: "tenant-001",
        workflowId: "workflow-001",
        executionId: "execution-005",
        eventType: "COMPENSATION_FAILED",
        status: "FAILED",
        data: { message: "Compensation failed" }
    }
];

let acknowledgements = 0;

client.on("open", () => {
    console.log("Connected to Workflow Server!");

    events.forEach((event, index) => {
        setTimeout(() => {
            event.timestamp = new Date().toISOString();

            client.send(JSON.stringify(event));

            console.log("Event Sent:", event.eventType);
        }, index * 1000);
    });
});

client.on("message", (data) => {
    const response = JSON.parse(data.toString());

    if (response.type === "ACKNOWLEDGEMENT") {
        acknowledgements++;

        console.log("ACK Received:", response.eventId);

        if (acknowledgements === events.length) {
            console.log("All 9 events tested successfully!");
            client.close();
        }
    } else {
        console.log("Server Response:", response);
    }
});

client.on("error", (error) => {
    console.log("WebSocket Error:", error.message);
});

client.on("ping", () => {
    console.log("Ping received from server!");
});
