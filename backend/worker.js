require("dotenv").config();

const { connectDB, closeDB } = require("./config/db");
const { startSandboxProcess, stopSandboxProcess } = require("./services/sandboxProcess");
const { startWorkflowEventListener, stopWorkflowEventListener } = require("./services/workflowEventListener");

let stopping = false;

const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`Workflow worker shutting down (${signal})`);
    try {
        await stopWorkflowEventListener();
        await stopSandboxProcess();
        await closeDB();
        process.exit(0);
    } catch (error) {
        console.error("Workflow worker shutdown failed:", error.message);
        process.exit(1);
    }
};

const start = async () => {
    try {
        await startSandboxProcess();
        await connectDB();
        startWorkflowEventListener();
        console.log("Workflow event worker is ready");
    } catch (error) {
        await stopSandboxProcess();
        await closeDB();
        console.error("Workflow worker startup failed:", error.message);
        process.exit(1);
    }
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
void start();
