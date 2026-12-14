const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const metrics = require("./metricsService");
const CONCURRENCY_LEASE_MS = 120_000;
const CONCURRENCY_HEARTBEAT_MS = 30_000;

const makeQuotaError = (quota) => {
    const error = new Error(`Tenant ${quota} quota exceeded`);
    error.code = "TENANT_QUOTA_EXCEEDED";
    error.quota = quota;
    return error;
};

const ensureDocument = async (collection, filter, initial) => {
    const found = await collection.findOne(filter, { projection: { _id: 1 } });
    if (found) return;
    try {
        await collection.insertOne(typeof initial === "function" ? await initial() : initial);
    } catch (error) {
        if (error.code !== 11000) throw error;
    }
};

const reserveCounter = async ({ collection, filter, field, limit }) => {
    const boundedFilter = limit
        ? { ...filter, $expr: { $lt: [{ $ifNull: [`$${field}`, 0] }, limit] } }
        : filter;
    const result = await collection.updateOne(boundedFilter, {
        $inc: { [field]: 1 },
        $set: { updatedAt: new Date() }
    });
    if (!result.matchedCount && limit) throw makeQuotaError(field);
    if (!result.matchedCount) throw new Error("Tenant usage counter is unavailable");
};

const releaseCounter = async (collection, filter, field) => {
    await collection.updateOne(
        { ...filter, [field]: { $gt: 0 } },
        { $inc: { [field]: -1 }, $set: { updatedAt: new Date() } }
    );
};

const readTenantQuotas = async (tenantId) => {
    const tenant = await getDB().collection("tenants").findOne(
        { _id: new ObjectId(tenantId) },
        { projection: { quotas: 1 } }
    );
    const source = tenant?.quotas || {};
    return Object.fromEntries(["maxWorkflows", "maxDailyExecutions", "maxConcurrentExecutions"]
        .filter(key => Number.isSafeInteger(source[key]) && source[key] > 0)
        .map(key => [key, source[key]]));
};

const reserveExecutionCapacity = async (tenantId, executionId) => {
    const db = getDB();
    const tenantObjectId = new ObjectId(tenantId);
    const quotas = await readTenantQuotas(tenantId);
    const concurrency = db.collection("tenantConcurrency");
    const daily = db.collection("tenantDailyUsage");
    const concurrencyFilter = { tenantId: tenantObjectId };
    const day = new Date().toISOString().slice(0, 10);
    const dailyFilter = { tenantId: tenantObjectId, day };

    await ensureDocument(concurrency, concurrencyFilter, {
        ...concurrencyFilter, leases: [], updatedAt: new Date()
    });
    await ensureDocument(daily, dailyFilter, async () => {
        const dayStart = new Date(`${day}T00:00:00.000Z`);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        const executionCount = await db.collection("executions").countDocuments({
            tenantId: tenantObjectId,
            createdAt: { $gte: dayStart, $lt: dayEnd }
        });
        return { ...dailyFilter, executionCount, createdAt: new Date(), updatedAt: new Date() };
    });

    const now = new Date();
    await concurrency.updateOne(concurrencyFilter, {
        $pull: { leases: { expiresAt: { $lte: now } } },
        $set: { updatedAt: now }
    });
    const lease = { executionId: String(executionId), expiresAt: new Date(Date.now() + CONCURRENCY_LEASE_MS) };
    const leaseFilter = quotas.maxConcurrentExecutions
        ? { ...concurrencyFilter, $expr: { $lt: [
            { $size: { $ifNull: ["$leases", []] } }, quotas.maxConcurrentExecutions
        ] } }
        : concurrencyFilter;
    const acquired = await concurrency.updateOne(leaseFilter, {
        $push: { leases: lease }, $set: { updatedAt: new Date() }
    });
    if (!acquired.matchedCount) throw makeQuotaError("maxConcurrentExecutions");
    try {
        await reserveCounter({ collection: daily, filter: dailyFilter,
            field: "executionCount", limit: quotas.maxDailyExecutions });
    } catch (error) {
        await concurrency.updateOne(concurrencyFilter, { $pull: { leases: { executionId: lease.executionId } } });
        throw error;
    }

    metrics.increment("executions.active");
    const heartbeat = setInterval(() => {
        concurrency.updateOne(
            { ...concurrencyFilter, "leases.executionId": lease.executionId },
            { $set: { "leases.$.expiresAt": new Date(Date.now() + CONCURRENCY_LEASE_MS), updatedAt: new Date() } }
        ).catch(error => console.error("Execution quota lease renewal failed:", error.message));
    }, CONCURRENCY_HEARTBEAT_MS);
    heartbeat.unref();
    let finalized = false;
    const finish = async (cancelDailyCount = false) => {
        if (finalized) return;
        finalized = true;
        clearInterval(heartbeat);
        await concurrency.updateOne(concurrencyFilter, { $pull: { leases: { executionId: lease.executionId } } });
        metrics.increment("executions.active", -1);
        if (cancelDailyCount) await releaseCounter(daily, dailyFilter, "executionCount");
    };
    return {
        finish: () => finish(false),
        cancel: () => finish(true)
    };
};

const reserveWorkflowSlot = async (tenantId) => {
    const db = getDB();
    const tenantObjectId = new ObjectId(tenantId);
    const quotas = await readTenantQuotas(tenantId);
    const collection = db.collection("tenantWorkflowUsage");
    const filter = { tenantId: tenantObjectId };
    await ensureDocument(collection, filter, async () => ({
        ...filter,
        workflowCount: await db.collection("workflows").countDocuments(filter),
        updatedAt: new Date()
    }));
    await reserveCounter({ collection, filter, field: "workflowCount", limit: quotas.maxWorkflows });

    let finalized = false;
    return {
        cancel: async () => {
            if (finalized) return;
            finalized = true;
            await releaseCounter(collection, filter, "workflowCount");
        }
    };
};

const getTenantUsage = async (tenantId) => {
    const db = getDB();
    const tenantObjectId = new ObjectId(tenantId);
    const day = new Date().toISOString().slice(0, 10);
    const dayStart = new Date(`${day}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const [quotas, daily, concurrency, workflows] = await Promise.all([
        readTenantQuotas(tenantId),
        db.collection("tenantDailyUsage").findOne({ tenantId: tenantObjectId, day }),
        db.collection("tenantConcurrency").findOne({ tenantId: tenantObjectId }),
        db.collection("tenantWorkflowUsage").findOne({ tenantId: tenantObjectId })
    ]);
    return {
        day,
        quotas,
        usage: {
            executionsToday: daily?.executionCount ?? await db.collection("executions").countDocuments({
                tenantId: tenantObjectId, createdAt: { $gte: dayStart, $lt: dayEnd }
            }),
            activeExecutions: (concurrency?.leases || []).filter(lease => lease.expiresAt > new Date()).length,
            workflows: workflows?.workflowCount ?? await db.collection("workflows").countDocuments({ tenantId: tenantObjectId })
        }
    };
};

module.exports = { reserveExecutionCapacity, reserveWorkflowSlot, getTenantUsage };
