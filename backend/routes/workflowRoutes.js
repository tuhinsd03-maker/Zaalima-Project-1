const express = require("express");

const {
    createWorkflowController,
    getTenantWorkflowsController
} = require("../controllers/workflowController");

const router = express.Router();

router.post("/", createWorkflowController);

router.get("/tenant/:tenantId", getTenantWorkflowsController);

module.exports = router;