const fs = require("node:fs");
const envFile = require("node:path").join(__dirname, "..", "backend", ".env");
if (fs.existsSync(envFile)) require("node:process").loadEnvFile(envFile);

const { createHash, randomUUID } = require("node:crypto");
const { ObjectId } = require("mongodb");
const WebSocket = require("ws");
const { MongoClient } = require("mongodb");

const PORT = Number(process.env.WS_PORT || 8080);
const DB_NAME = process.env.MONGODB_DB || "zaalima";
const COLLECTION_NAME = process.env.WORKFLOW_EVENTS_COLLECTION || "workflowEvents";
const allowedOrigins = new Set((process.env.WS_ALLOWED_ORIGINS ||
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000").split(",").map(x => x.trim()));
const mongoClient = new MongoClient(process.env.MONGODB_URI);
const server = new WebSocket.Server({
    port: PORT,
    maxPayload: 128 * 1024,
    verifyClient: ({ origin, req }, done) => {
        const url = new URL(req.url || "/", "http://127.0.0.1");
        done(Boolean(origin && allowedOrigins.has(origin) && url.pathname === "/ws"));
    }
});
const socketsByTenant = new Map();
const allowedEventTypes = new Set(["WORKFLOW_STARTED", "WORKFLOW_COMPLETED", "WORKFLOW_FAILED",
    "STEP_STARTED", "STEP_COMPLETED", "STEP_FAILED", "COMPENSATION_STARTED",
    "COMPENSATION_COMPLETED", "COMPENSATION_FAILED"]);

const broadcastTenant = (tenantId, event) => {
    const sockets = socketsByTenant.get(String(tenantId));
    if (!sockets) return;
    const message = JSON.stringify(event);
    for (const socket of sockets) {
        if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
};

server.on("connection", async (socket, request) => {
    try {
        const url = new URL(request.url, "http://127.0.0.1");
        const ticket = url.searchParams.get("ticket");
        if (!ticket || ticket.length > 256) return socket.close(4401, "Unauthorized");
        const tokenHash = createHash("sha256").update(ticket).digest("hex");
        const collection = mongoClient.db(DB_NAME).collection("websocketTickets");
        const deletion = await collection.findOneAndDelete({ tokenHash, expiresAt: { $gt: new Date() } });
        const ticketDoc = deletion?.value || deletion;
        if (!ticketDoc?.tenantId) return socket.close(4401, "Unauthorized");

        socket.tenantId = String(ticketDoc.tenantId);
        socket.isAlive = true;
        socket.on("pong", () => { socket.isAlive = true; });
        if (!socketsByTenant.has(socket.tenantId)) socketsByTenant.set(socket.tenantId, new Set());
        socketsByTenant.get(socket.tenantId).add(socket);
        socket.send(JSON.stringify({ type: "STREAM_READY" }));
        socket.on("message", async raw => {
            try {
                const body = JSON.parse(raw.toString());
                if (!body || !ObjectId.isValid(body.workflowId) || !allowedEventTypes.has(body.eventType) ||
                    !body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
                    socket.send(JSON.stringify({ type: "ERROR", message: "Invalid workflow event" }));
                    return;
                }
                const timestamp = new Date().toISOString();
                const eventId = randomUUID();
                await mongoClient.db(DB_NAME).collection(COLLECTION_NAME).insertOne({
                    eventId, tenantId: socket.tenantId, workflowId: String(body.workflowId),
                    executionId: String(body.executionId || eventId), eventType: body.eventType,
                    status: "PENDING", timestamp, data: body.data,
                    triggerStatus: "PENDING", receivedAt: timestamp
                });
                socket.send(JSON.stringify({ type: "ACKNOWLEDGEMENT", status: "received", eventId, timestamp }));
            } catch {
                socket.send(JSON.stringify({ type: "ERROR", message: "Unable to process workflow event" }));
            }
        });
        socket.on("close", () => {
            const sockets = socketsByTenant.get(socket.tenantId);
            sockets?.delete(socket);
            if (sockets?.size === 0) socketsByTenant.delete(socket.tenantId);
        });
    } catch (error) {
        console.error("WebSocket authorization failed:", error.message);
        socket.close(1011, "Authorization failed");
    }
});

const main = async () => {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
    await mongoClient.connect();
    const db = mongoClient.db(DB_NAME);
    const stream = db.watch([{ $match: { "ns.coll": COLLECTION_NAME,
        operationType: { $in: ["insert", "update", "replace"] } } }], { fullDocument: "updateLookup" });
    stream.on("change", change => {
        const event = change.fullDocument;
        if (!event) return;
        if (event.triggerStatus === "TRACE") {
            broadcastTenant(event.tenantId, { type: "LIVE_EXECUTION_TRACE", ...event });
            return;
        }
        if (change.operationType === "insert" && event.triggerStatus === "PENDING") {
            broadcastTenant(event.tenantId, {
                type: "WORKFLOW_TRIGGER", eventId: event.eventId,
                workflowId: event.workflowId, status: "TRIGGERED", timestamp: new Date().toISOString()
            });
        }
    });
    stream.on("error", error => console.error("Event stream error:", error.message));
};

setInterval(() => {
    for (const socket of server.clients) {
        if (socket.isAlive === false) {
            socket.terminate();
            continue;
        }
        socket.isAlive = false;
        socket.ping();
    }
}, 30_000).unref();

server.on("listening", () => console.log(`Tenant-scoped WebSocket stream listening on ${PORT}`));
process.once("SIGINT", async () => { server.close(); await mongoClient.close(); process.exit(0); });
process.once("SIGTERM", async () => { server.close(); await mongoClient.close(); process.exit(0); });
main().catch(error => { console.error("Realtime service startup failed:", error.message); process.exitCode = 1; });
