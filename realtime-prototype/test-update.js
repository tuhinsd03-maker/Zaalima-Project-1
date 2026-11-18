require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const { MongoClient } = require("mongodb");

async function testUpdate() {
    const client = new MongoClient(process.env.MONGODB_URI);

    try {
        await client.connect();

        const collection = client
            .db("workflowDB")
            .collection("workflowEvents");

        const result = await collection.updateOne(
            { eventId: "test-001" },
            {
                $set: {
                    status: "COMPLETED",
                    timestamp: new Date().toISOString()
                }
            }
        );

        console.log("Matched:", result.matchedCount);
        console.log("Updated:", result.modifiedCount);

    } catch (error) {
        console.error(error);
    } finally {
        await client.close();
    }
}

testUpdate();