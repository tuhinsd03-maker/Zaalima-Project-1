const express = require("express");

const {
    createWorkflowController,
    getTenantWorkflowsController
} = require("../controllers/workflowController");

const router = express.Router();

const apiKeyAuth = require("../middleware/apiKeyAuth");

router.post("/", apiKeyAuth, createWorkflowController);

router.get("/", apiKeyAuth, getTenantWorkflowsController);

module.exports = router;