
const WebSocket = require("ws");
const { logEvent } = require("./logger");

const server = new WebSocket.Server({ port: 8080 });

console.log("WebSocket Server running on port 8080");

server.on("connection", (socket) => {
    console.log("Client connected!");

    socket.send(JSON.stringify({
        type: "CONNECTION",
        message: "Connected to Workflow Server",
        timestamp: new Date().toISOString()
    }));

    socket.on("message", (data) => {
        try {
            const event = JSON.parse(data.toString());

            const receivedAt = new Date();

            const logData = {
                ...event,
                receivedAt: receivedAt.toISOString(),
                latencyMs: event.timestamp
                    ? Math.max(0, receivedAt.getTime() - new Date(event.timestamp).getTime())
                    : null
            };

            logEvent(logData);

            socket.send(JSON.stringify({
                type: "ACKNOWLEDGEMENT",
                status: "received",
                eventId: event.eventId,
                timestamp: new Date().toISOString()
            }));

        } catch (error) {
            console.log("Invalid workflow event:", error.message);

            socket.send(JSON.stringify({
                type: "ERROR",
                message: "Invalid workflow event"
            }));
        }
    });

    socket.on("close", () => {
        console.log("Client disconnected!");
    });
});
