
const fs = require("fs");

function getMonitoringStats() {
    const file = "execution.log";

    if (!fs.existsSync(file)) {
        console.log("No execution logs found.");
        return;
    }

    const lines = fs.readFileSync(file, "utf8")
        .split("\n")
        .filter(line => line.trim() !== "");

    let events = [];

    try {
        events = lines.map(line => JSON.parse(line));
    } catch (error) {
        console.log("Error: Invalid JSON in execution.log");
        return;
    }

    const totalEvents = events.length;

    const successfulEvents = events.filter(
        event => event.status === "success"
    ).length;

    const failedEvents = events.filter(
        event => event.status === "failed"
    ).length;

    const runningEvents = events.filter(
        event => event.status === "running"
    ).length;

    const pendingEvents = events.filter(
        event => event.status === "pending"
    ).length;

    const otherEvents = totalEvents -
        successfulEvents -
        failedEvents -
        runningEvents -
        pendingEvents;

    const averageLatency = totalEvents
        ? events.reduce(
            (sum, event) => sum + (Number(event.latencyMs) || 0), 0
        ) / totalEvents
        : 0;

    const successRate = totalEvents
        ? (successfulEvents / totalEvents) * 100
        : 0;

    const failureRate = totalEvents
        ? (failedEvents / totalEvents) * 100
        : 0;

    console.log("\n===== EXECUTION MONITORING =====");
    console.log("--------------------------------");
    console.log("Total Events:", totalEvents);
    console.log("Successful Events:", successfulEvents);
    console.log("Failed Events:", failedEvents);
    console.log("Running Events:", runningEvents);
    console.log("Pending Events:", pendingEvents);
    console.log("Other Events:", otherEvents);
    console.log("--------------------------------");
    console.log("Success Rate:", successRate.toFixed(2) + "%");
    console.log("Failure Rate:", failureRate.toFixed(2) + "%");
    console.log("Average Latency:", averageLatency.toFixed(2), "ms");
    console.log("--------------------------------");
}

getMonitoringStats();
