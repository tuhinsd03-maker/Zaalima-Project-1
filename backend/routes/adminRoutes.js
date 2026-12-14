const express = require("express");
const adminAuth = require("../middleware/adminAuth");
const metrics = require("../services/metricsService");

const router = express.Router();
router.get("/metrics", adminAuth, (_req, res) => res.json(metrics.snapshot()));
router.get("/metrics/prometheus", adminAuth, (_req, res) => {
    res.set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
        .send(metrics.prometheus());
});

module.exports = router;
