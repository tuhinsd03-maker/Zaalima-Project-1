const { MongoClient } = require("mongodb");

let client;
let db;

const connectDB = async () => {
    try {
       const uri = process.env.MONGODB_URI;
        
        if (!uri){
            throw new Error("MONGODB_URI is missing from .env");
        }

        client = new MongoClient(uri);

        await client.connect();

        db = client.db(process.env.MONGODB_DB || "zaalima");

        const tenants = db.collection("tenants");

        await tenants.createIndex(
            { slug: 1 },
            { unique: true }
        );

        const workflows = db.collection("workflows");

        await workflows.createIndex(
            { tenantId: 1 }
        );

        await workflows.createIndex(
            { tenantId: 1, createdAt: -1 }
        );

        await db.collection("executions").createIndex(
            { tenantId: 1, triggerEventId: 1 },
            {
                unique: true,
                partialFilterExpression: { triggerEventId: { $type: "string" } }
            }
        );
        await db.collection("executions").createIndex({ tenantId: 1, createdAt: -1 });

        await db.collection("deadLetters").createIndex({ tenantId: 1, createdAt: -1 });
        await db.collection("deadLetters").createIndex({ tenantId: 1, status: 1, createdAt: -1 });
        await db.collection("websocketTickets").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        await db.collection("tenantDailyUsage").createIndex({ tenantId: 1, day: 1 }, { unique: true });
        await db.collection("tenantConcurrency").createIndex({ tenantId: 1 }, { unique: true });
        await db.collection("tenantWorkflowUsage").createIndex({ tenantId: 1 }, { unique: true });

        console.log("Tenant, workflow, and execution indexes are ready!");

        console.log("MongoDB connected successfully!");

        return db;

    } catch (error) {
        console.error("MongoDB connection failed:", error.message);
        throw error;
    }
};

const getDB = () => {
    if (!db) {
        throw new Error("Database is not connected!");
    }
    return db;
}

const closeDB = async () => {
    if (client) await client.close();
    client = null;
    db = null;
};

module.exports = { connectDB, getDB, closeDB };
