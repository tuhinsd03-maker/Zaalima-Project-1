
const WebSocket = require("ws");
const { logEvent } = require("./logger");

const server = new WebSocket.Server({ port: 8080 });

console.log("WebSocket Server running on port 8080");

server.on("connection", (socket) => {
    console.log("Client connected!");
    socket.isAlive = true;

socket.on("pong", () => {
    socket.isAlive = true;
    console.log("Pong received! Client is active.");
});

    socket.on("message", (data) => {
        try {
            const event = JSON.parse(data.toString());

            // Validate required fields
            if (
                !event.eventId ||
                !event.workflowId ||
                !event.type ||
                !event.status
            ) {
                socket.send(JSON.stringify({
                    type: "ERROR",
                    message: "Missing required fields: eventId, workflowId, type, status"
                }));

                console.log("Invalid event rejected");
                return;
            }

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
            socket.send(JSON.stringify({
                type: "ERROR",
                message: "Invalid workflow event JSON"
            }));

            console.log("Invalid JSON:", error.message);
        }
    });

    socket.on("close", () => {
        console.log("Client disconnected!");
    });
});

// Heartbeat: check client connection every 5 seconds
setInterval(() => {
    server.clients.forEach((socket) => {
        if (socket.isAlive === false) {
            console.log("Client not responding. Terminating connection.");
            return socket.terminate();
        }

        socket.isAlive = false;
        socket.ping();
        console.log("Ping sent to client.");
    });
}, 5000);