
const WebSocket = require("ws");

const client = new WebSocket("ws://localhost:8080");

const events = [
    {
        eventId: "event-001",
        workflowId: "workflow-001",
        type: "WORKFLOW_STARTED",
        status: "running"
    },
    {
        eventId: "event-002",
        workflowId: "workflow-001",
        type: "WORKFLOW_STEP_COMPLETED",
        status: "success"
    },
    {
        eventId: "event-003",
        workflowId: "workflow-001",
        type: "WORKFLOW_FAILED",
        status: "failed"
    }
];

let acknowledgements = 0;

client.on("open", () => {
    console.log("Connected to Workflow Server!");

    events.forEach((event, index) => {
        setTimeout(() => {
            event.timestamp = new Date().toISOString();
            client.send(JSON.stringify(event));
            console.log("Event Sent:", event.type);
        }, index * 1000);
    });
});

client.on("message", (data) => {
    const response = JSON.parse(data.toString());

    if (response.type === "ACKNOWLEDGEMENT") {
        acknowledgements++;
        console.log("ACK Received:", response.eventId);

        if (acknowledgements === events.length) {
            console.log("All 3 events tested successfully!");
            client.close();
        }
    }
});

client.on("error", (error) => {
    console.log("WebSocket Error:", error.message);
});

client.on("ping", () => {
    console.log("Ping received from server!");
});