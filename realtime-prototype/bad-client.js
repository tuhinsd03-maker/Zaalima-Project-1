
const WebSocket = require("ws");

const client = new WebSocket("ws://localhost:8080");

client.on("open", () => {
    console.log("Connected to Server!");

    console.log("Sending event without Event ID...");

    const workflowEvent = {
        workflowId: "workflow-001",
        type: "WORKFLOW_STARTED",
        status: "running",
        timestamp: new Date().toISOString()
    };

    client.send(JSON.stringify(workflowEvent));
});

client.on("message", (data) => {
    console.log("Server Response:", data.toString());

    client.close();
});

client.on("close", () => {
    console.log("Test completed!");
});

client.on("error", (error) => {
    console.log("Client Error:", error.message);
});
