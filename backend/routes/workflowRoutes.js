const express = require("express");

const {
    createWorkflowController,
    updateWorkflowController,
    triggerWorkflowEventController,
    getTenantWorkflowsController
} = require("../controllers/workflowController");

const router = express.Router();

const apiKeyAuth = require("../middleware/apiKeyAuth");

router.post("/", apiKeyAuth, createWorkflowController);

router.get("/", apiKeyAuth, getTenantWorkflowsController);
router.post("/:workflowId/events", apiKeyAuth, triggerWorkflowEventController);
router.put("/:workflowId", apiKeyAuth, updateWorkflowController);

module.exports = router;
