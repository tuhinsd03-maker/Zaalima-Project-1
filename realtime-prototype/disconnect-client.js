
const WebSocket = require("ws");

const client = new WebSocket("ws://localhost:8080");

client.on("open", () => {
    console.log("Connected to Server!");

    console.log("Sending disconnect test event...");

    client.send(JSON.stringify({
        eventId: "disconnect-001",
        workflowId: "workflow-001",
        type: "DISCONNECT_TEST",
        status: "running",
        timestamp: new Date().toISOString()
    }));

    setTimeout(() => {
        console.log("Closing client connection...");
        client.close();
    }, 1000);
});

client.on("message", (data) => {
    console.log("Server Response:", data.toString());
});

client.on("close", () => {
    console.log("Client disconnected successfully!");
});

client.on("error", (error) => {
    console.log("Client Error:", error.message);
});
