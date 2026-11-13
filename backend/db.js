const { MongoClient } = require("mongodb");

const uri = process.env.MONGODB_URI;

const client = new MongoClient(uri);

async function connectDB() {
    try {
        await client.connect();

        console.log("MongoDB connected successfully!");

        const db = client.db("zaalima_workflows");

        return db;

    } catch (error) {
        console.error("MongoDB connection failed:", error);
        throw error;
    }
}

module.exports = connectDB;