const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { createExecution } = require("./executionServices");

let changeStream;
let listenerStopping = false;
let recoveryTask;
const activeHandlers = new Set();

const trackHandler = (handler) => {
    const tracked = Promise.resolve(handler).finally(() => activeHandlers.delete(tracked));
    activeHandlers.add(tracked);
    return tracked;
};

const toObjectId = (value) => ObjectId.isValid(value) ? new ObjectId(value) : null;

const handleWorkflowEvent = async (event, operationType = "insert") => {
    const tenantId = toObjectId(event?.tenantId);
    const workflowId = toObjectId(event?.workflowId);
    if (!event?._id || !tenantId || !workflowId) return;

    const db = getDB();
    const events = db.collection(
        process.env.WORKFLOW_EVENTS_COLLECTION || "workflowEvents"
    );
    const claimFilter = operationType === "insert"
        ? {
            _id: event._id,
            $or: [
                { triggerStatus: { $exists: false } },
                { triggerStatus: "PENDING" }
            ]
        }
        : { _id: event._id, triggerStatus: "PENDING" };
    const claimed = await events.updateOne(
        claimFilter,
        {
            $set: {
                triggerStatus: "PROCESSING",
                triggerStartedAt: new Date()
            }
        }
    );

    if (claimed.matchedCount !== 1) return;

    const triggerEventId = String(event._id);
    const input = event.input ?? event.data ?? {};

    try {
        const execution = await createExecution({
            tenantId: tenantId.toString(),
            workflowId: workflowId.toString(),
            input,
            triggerEventId
        });

        const succeeded = execution.status === "completed";
        await events.updateOne(
            { _id: event._id },
            {
                $set: {
                    triggerStatus: succeeded ? "COMPLETED" : "FAILED",
                    workflowExecutionId: execution._id,
                    triggerCompletedAt: new Date(),
                    ...(succeeded ? {} : {
                        triggerError: "Workflow execution did not complete successfully"
                    })
                }
            }
        );
    } catch (error) {
        const execution = await db.collection("executions").findOne({
            tenantId,
            triggerEventId
        }).catch(() => null);

        await events.updateOne(
            { _id: event._id },
            {
                $set: {
                    triggerStatus: "FAILED",
                    triggerError: "Workflow execution failed; inspect its execution record",
                    triggerCompletedAt: new Date(),
                    ...(execution ? { workflowExecutionId: execution._id } : {})
                }
            }
        );
        console.error("Workflow event could not be executed:", error.message);
    }
};

const recoverPendingWorkflowEvents = async (events) => {
    const pendingEvents = events.find({ triggerStatus: "PENDING" });

    for await (const event of pendingEvents) {
        if (listenerStopping) break;
        await trackHandler(handleWorkflowEvent(event, "insert"));
    }
};

const startWorkflowEventListener = () => {
    if (changeStream) return changeStream;
    listenerStopping = false;

    const collectionName = process.env.WORKFLOW_EVENTS_COLLECTION || "workflowEvents";
    const events = getDB().collection(collectionName);
    changeStream = events.watch(
        [{
            $match: {
                operationType: { $in: ["insert", "update", "replace"] }
            }
        }],
        { fullDocument: "updateLookup" }
    );

    changeStream.on("change", change => {
        trackHandler(handleWorkflowEvent(change.fullDocument, change.operationType)).catch(error => {
            console.error("Workflow Change Stream handler failed:", error.message);
        });
    });
    changeStream.on("error", error => {
        console.error("Workflow Change Stream stopped:", error.message);
    });

    recoveryTask = recoverPendingWorkflowEvents(events).catch(error => {
        console.error("Pending workflow event recovery failed:", error.message);
    });

    console.log(`Workflow Change Stream listening on ${collectionName}`);
    return changeStream;
};

const stopWorkflowEventListener = async () => {
    listenerStopping = true;
    if (!changeStream) return;
    const stream = changeStream;
    changeStream = null;
    await stream.close();
    if (recoveryTask) await recoveryTask;
    await Promise.allSettled([...activeHandlers]);
    recoveryTask = null;
};

module.exports = {
    startWorkflowEventListener,
    stopWorkflowEventListener
};
