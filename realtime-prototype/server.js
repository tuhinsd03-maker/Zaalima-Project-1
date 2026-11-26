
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

console.log(`WebSocket Server running on port ${PORT}`);

const allowedEventTypes = [
    "WORKFLOW_STARTED",
    "WORKFLOW_COMPLETED",
    "WORKFLOW_FAILED",
    "STEP_STARTED",
    "STEP_COMPLETED",
    "STEP_FAILED",
    "COMPENSATION_STARTED",
    "COMPENSATION_COMPLETED",
    "COMPENSATION_FAILED"
];

const allowedStatuses = [
    "PENDING",
    "RUNNING",
    "COMPLETED",
    "FAILED",
    "COMPENSATING",
    "ROLLED_BACK"
];

// Validate event using team leader's schema
function validateEvent(event) {
    if (!event || typeof event !== "object" || Array.isArray(event)) {
        return "Event must be a JSON object";
    }

    const requiredFields = [
        "eventId",
        "tenantId",
        "workflowId",
        "executionId",
        "eventType",
        "status",
        "timestamp",
        "data"
    ];

    for (const field of requiredFields) {
        if (event[field] === undefined || event[field] === null) {
            return `Missing required field: ${field}`;
        }
    }

    const idFields = [
        "eventId",
        "tenantId",
        "workflowId",
        "executionId"
    ];

    for (const field of idFields) {
        if (typeof event[field] !== "string" || !event[field].trim()) {
            return `Invalid field: ${field}`;
        }
    }

    if (!allowedEventTypes.includes(event.eventType)) {
        return "Invalid eventType";
    }

    if (!allowedStatuses.includes(event.status)) {
        return "Invalid status";
    }

    if (
        typeof event.timestamp !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T/.test(event.timestamp) ||
        Number.isNaN(Date.parse(event.timestamp))
    ) {
        return "Invalid ISO timestamp";
    }

    if (
        typeof event.data !== "object" ||
        event.data === null ||
        Array.isArray(event.data)
    ) {
        return "Data must be an object";
    }

    return null;
}

// Broadcast to connected clients
function broadcast(data) {
    const message = JSON.stringify(data);

    server.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

// Send live execution trace to the event sender
function sendLiveTrace(socket, event, receivedAt) {
    const trace = {
        type: "LIVE_EXECUTION_TRACE",
        eventId: event.eventId,
        tenantId: event.tenantId,
        workflowId: event.workflowId,
        executionId: event.executionId,
        eventType: event.eventType,
        status: event.status,
        timestamp: event.timestamp,
        receivedAt: receivedAt.toISOString(),
        latencyMs: Math.max(
            0,
            receivedAt.getTime() - new Date(event.timestamp).getTime()
        ),
        data: event.data
    };

    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(trace));
    }

    console.log("LIVE EXECUTION TRACE:", trace);
}

// Trigger workflow after MongoDB detects an event
async function triggerWorkflow(event) {
    console.log("--------------------------------");
    console.log("WORKFLOW TRIGGER DETECTED!");
    console.log("Workflow ID:", event.workflowId);
    console.log("Event ID:", event.eventId);
    console.log("Event Type:", event.eventType);

    const triggerData = {
        type: "WORKFLOW_TRIGGER",
        status: "TRIGGERED",
        eventId: event.eventId,
        tenantId: event.tenantId,
        workflowId: event.workflowId,
        executionId: event.executionId,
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

// MongoDB Change Stream listener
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

            if (!event) {
                console.log("Full document not available");
                return;
            }

            const validationError = validateEvent(event);

            if (validationError) {
                console.log("Invalid MongoDB event:", validationError);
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

// WebSocket client connection
server.on("connection", (socket) => {
    console.log("Client connected!");

    socket.isAlive = true;

    socket.on("pong", () => {
        socket.isAlive = true;
        console.log("Pong received! Client is active.");
    });

    socket.on("message", async (data) => {
        try {
            let event;

            try {
                event = JSON.parse(data.toString());
            } catch {
                socket.send(JSON.stringify({
                    type: "ERROR",
                    message: "Invalid workflow event JSON"
                }));
                return;
            }

            const validationError = validateEvent(event);

            if (validationError) {
                socket.send(JSON.stringify({
                    type: "ERROR",
                    message: validationError
                }));

                console.log("Invalid event rejected:", validationError);
                return;
            }

            if (!workflowEventsCollection) {
                throw new Error("MongoDB is not connected yet");
            }

            const receivedAt = new Date();

            const eventTimestamp = new Date(event.timestamp).getTime();

            const logData = {
                ...event,
                receivedAt: receivedAt.toISOString(),
                latencyMs: Math.max(
                    0,
                    receivedAt.getTime() - eventTimestamp
                )
            };

            logEvent(logData);

            // Save event in MongoDB.
            // Change Stream detects this insert and triggers workflow.
            await workflowEventsCollection.insertOne(logData);
            sendLiveTrace(socket, event, receivedAt);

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
                message: "Unable to process workflow event"
            }));

            console.error("Event Error:", error.message);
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
