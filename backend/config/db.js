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

        console.log("Tenant and workflow indexes are ready!");

        console.log("Tenant collection and indexes are ready!");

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

module.exports = { connectDB, getDB };