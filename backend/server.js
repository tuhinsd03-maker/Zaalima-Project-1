require("dotenv").config();

const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const apiLimiter = require("./middleware/rateLimit");
const { connectDB, closeDB } = require("./config/db");
const {
    startWorkflowEventListener,
    stopWorkflowEventListener
} = require("./services/workflowEventListener");

const tenantRoutes = require("./routes/tenantRoutes");
const workflowRoutes = require("./routes/workflowRoutes");
const executionRoutes = require("./routes/executionRoutes");
const adminRoutes = require("./routes/adminRoutes");
const { startSandboxProcess, stopSandboxProcess, isSandboxProcessReady } = require("./services/sandboxProcess");
const { getDB } = require("./config/db");

const app = express();
const frontendDirectory = [
    path.join(__dirname, "public"),
    path.resolve(__dirname, "..", "dist")
].find(directory => fs.existsSync(path.join(directory, "index.html")));

app.use(apiLimiter);

app.use(express.json());

app.use("/api/tenant", tenantRoutes);
app.use("/api/workflows", workflowRoutes);
app.use("/api/executions", executionRoutes);
app.use("/api/admin", adminRoutes);

app.get("/healthz", async (_req, res) => {
    try {
        await getDB().command({ ping: 1 });
        if (!isSandboxProcessReady()) throw new Error("Sandbox is unavailable");
        res.status(200).json({ status: "ready" });
    } catch {
        res.status(503).json({ status: "not_ready" });
    }
});

if (frontendDirectory) {
    app.use(express.static(frontendDirectory));
    app.get(/.*/, (req, res, next) => {
        if (req.path.startsWith("/api/")) return next();
        res.sendFile(path.join(frontendDirectory, "index.html"));
    });
} else {
    app.get("/", (_req, res) => {
        res.status(200).json({
            message: "Zaalima Backend is running! Build the frontend with npm run build to serve the app here.",
            status: "online"
        });
    });
}

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const eventListenerEnabled = process.env.WORKFLOW_EVENT_LISTENER_ENABLED !== "false";

const startServer = async () => {
    try {
        await startSandboxProcess();
        await connectDB();
        if (eventListenerEnabled) startWorkflowEventListener();

        const server = app.listen(PORT, HOST, () => {
            console.log(`Server running on ${HOST}:${PORT}`);
        });

        const shutdown = async () => {
            if (eventListenerEnabled) await stopWorkflowEventListener();
            await stopSandboxProcess();
            server.close(async () => {
                await closeDB();
                process.exit(0);
            });
        };

        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
    } catch (error) {
        await stopSandboxProcess();
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();
