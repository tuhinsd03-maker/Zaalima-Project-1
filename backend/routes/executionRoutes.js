
const express = require("express");

const {
    createExecutionController,
    getTenantExecutionsController
} = require("../controllers/executionController");

const router = express.Router();

const apiKeyAuth = require("../middleware/apiKeyAuth");

router.post("/", apiKeyAuth, createExecutionController);

router.get("/", apiKeyAuth, getTenantExecutionsController);

module.exports = router;
