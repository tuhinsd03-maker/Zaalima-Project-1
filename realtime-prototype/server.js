
require("dotenv").config();

const dns = require("dns");

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const WebSocket = require("ws");
const { MongoClient } = require("mongodb");
const { logEvent } = require("./logger");

const PORT = 8080;
const DB_NAME = "workflowDB";
const COLLECTION_NAME = "workflowEvents";

const mongoClient = new MongoClient(process.env.MONGODB_URI);

let workflowEventsCollection;

const server = new WebSocket.Server({ port: PORT });

console.log("WebSocket Server running on port 8080");

// Broadcast message to connected WebSocket clients
function broadcast(data) {
    const message = JSON.stringify(data);

    server.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

// Trigger workflow when MongoDB detects a relevant event
async function triggerWorkflow(event) {
    console.log("--------------------------------");
    console.log("WORKFLOW TRIGGER DETECTED!");
    console.log("Workflow ID:", event.workflowId);
    console.log("Event ID:", event.eventId);

    const triggerData = {
        type: "WORKFLOW_TRIGGER",
        status: "TRIGGERED",
        eventId: event.eventId,
        workflowId: event.workflowId,
        executionId: event.executionId || null,
        timestamp: new Date().toISOString()
    };

    broadcast(triggerData);

    logEvent({
        ...event,
        triggerStatus: "TRIGGERED",
        triggerSource: "MONGODB_CHANGE_STREAM",
        triggeredAt: new Date().toISOString()
    });

    console.log("Workflow trigger broadcast completed!");
    console.log("--------------------------------");
}

// Start MongoDB Change Stream listener
async function startMongoChangeStream() {
    if (!process.env.MONGODB_URI) {
        throw new Error("MONGODB_URI missing in .env file");
    }

    await mongoClient.connect();

    console.log("MongoDB Atlas connected successfully!");

    const db = mongoClient.db(DB_NAME);

    workflowEventsCollection = db.collection(COLLECTION_NAME);

    const pipeline = [
        {
            $match: {
                "ns.coll": COLLECTION_NAME,
                operationType: {
                    $in: ["insert", "update", "replace"]
                }
            }
        }
    ];

    const changeStream = db.watch(pipeline, {
        fullDocument: "updateLookup"
    });

    console.log("MongoDB Change Stream listening...");
    console.log("Monitoring collection:", COLLECTION_NAME);

    changeStream.on("change", async (change) => {
        try {
            const event = change.fullDocument;

            if (!event) return;

            if (
                !event.eventId ||
                !event.workflowId ||
                !(event.eventType || event.type) ||
                !event.status
            ) {
                console.log("Invalid workflow event detected");
                return;
            }

            console.log("MongoDB Change Detected:", change.operationType);

            await triggerWorkflow(event);

        } catch (error) {
            console.error("Change Stream Event Error:", error.message);
        }
    });

    changeStream.on("error", (error) => {
        console.error("Change Stream Error:", error.message);
    });
}

// WebSocket client connections
server.on("connection", (socket) => {
    console.log("Client connected!");

    socket.isAlive = true;

    socket.on("pong", () => {
        socket.isAlive = true;
        console.log("Pong received! Client is active.");
    });

    socket.on("message", async (data) => {
        try {
            const event = JSON.parse(data.toString());

            if (
                !event.eventId ||
                !event.workflowId ||
                !(event.eventType || event.type) ||
                !event.status
            ) {
                socket.send(JSON.stringify({
                    type: "ERROR",
                    message: "Missing required workflow event fields"
                }));

                console.log("Invalid event rejected");
                return;
            }

            const receivedAt = new Date();

            const eventTimestamp = event.timestamp
                ? new Date(event.timestamp).getTime()
                : NaN;

            const logData = {
                ...event,
                eventType: event.eventType || event.type,
                receivedAt: receivedAt.toISOString(),
                latencyMs: Number.isFinite(eventTimestamp)
                    ? Math.max(0, receivedAt.getTime() - eventTimestamp)
                    : null
            };

            if (!workflowEventsCollection) {
                throw new Error("MongoDB is not connected yet");
            }

            logEvent(logData);

            // Save event to MongoDB.
            // Change Stream will detect this insert automatically.
            await workflowEventsCollection.insertOne(logData);

            socket.send(JSON.stringify({
                type: "ACKNOWLEDGEMENT",
                status: "received",
                eventId: event.eventId,
                timestamp: new Date().toISOString()
            }));

            console.log("Workflow event saved to MongoDB!");

        } catch (error) {
            socket.send(JSON.stringify({
                type: "ERROR",
                message: error.message === "Invalid workflow event JSON"
                    ? error.message
                    : "Unable to process workflow event"
            }));

            console.log("Event Error:", error.message);
        }
    });

    socket.on("close", () => {
        console.log("Client disconnected!");
    });
});

// Heartbeat
setInterval(() => {
    server.clients.forEach((socket) => {
        if (socket.isAlive === false) {
            console.log("Client not responding. Terminating.");
            return socket.terminate();
        }

        socket.isAlive = false;
        socket.ping();
    });
}, 5000);

// Start MongoDB connection
startMongoChangeStream().catch((error) => {
    console.error("MongoDB Startup Error:", error.message);
});
