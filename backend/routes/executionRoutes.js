const express = require("express");
const { randomBytes, createHash } = require("node:crypto");
const { getDB } = require("../config/db");
const { getTenantUsage } = require("../services/tenantQuotaService");

const {
    createExecutionController,
    getTenantExecutionsController
} = require("../controllers/executionController");

const router = express.Router();

const apiKeyAuth = require("../middleware/apiKeyAuth");

router.post("/", apiKeyAuth, createExecutionController);

router.get("/", apiKeyAuth, getTenantExecutionsController);

router.get("/usage", apiKeyAuth, async (req, res) => {
    try {
        res.json(await getTenantUsage(req.tenant._id.toString()));
    } catch (error) {
        console.error("Could not read tenant usage:", error.message);
        res.status(500).json({ message: "Could not read tenant usage" });
    }
});

router.post("/stream-ticket", apiKeyAuth, async (req, res) => {
    try {
        const raw = randomBytes(32).toString("hex");
        await getDB().collection("websocketTickets").insertOne({
            tokenHash: createHash("sha256").update(raw).digest("hex"),
            tenantId: req.tenant._id,
            expiresAt: new Date(Date.now() + 60_000),
            createdAt: new Date()
        });
        res.status(201).json({ ticket: raw, expiresInSeconds: 60 });
    } catch (error) {
        console.error("Could not issue WebSocket ticket:", error.message);
        res.status(500).json({ message: "Could not create stream ticket" });
    }
});

router.get("/dead-letters", apiKeyAuth, async (req, res) => {
    try {
        const items = await getDB().collection("deadLetters")
            .find({ tenantId: req.tenant._id })
            .sort({ createdAt: -1 }).limit(100).toArray();
        res.json({ items });
    } catch (error) {
        console.error("Could not list dead letters:", error.message);
        res.status(500).json({ message: "Could not list dead letters" });
    }
});

router.post("/dead-letters/:id/discard", apiKeyAuth, async (req, res) => {
    const { ObjectId } = require("mongodb");
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid dead letter ID" });
    try {
        const result = await getDB().collection("deadLetters").updateOne(
            { _id: new ObjectId(req.params.id), tenantId: req.tenant._id, status: "pending_review" },
            { $set: { status: "discarded", updatedAt: new Date(), discardedAt: new Date() } }
        );
        if (!result.matchedCount) return res.status(404).json({ message: "Dead letter not found" });
        res.json({ status: "discarded" });
    } catch (error) {
        console.error("Could not discard dead letter:", error.message);
        res.status(500).json({ message: "Could not update dead letter" });
    }
});

module.exports = router;
