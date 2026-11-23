const express = require("express");
const { registerTenant, getAllTenants, getTenantById, updateTenantController } = require("../controllers/tenantController");

const router = express.Router();

const adminAuth = require("../middleware/adminAuth");

const {
    generateTenantApiKeyController
} = require("../controllers/apiKeyController");

router.post("/register", adminAuth, registerTenant);

router.get("/", adminAuth, getAllTenants);

router.get("/:id", adminAuth, getTenantById);

router.put("/:id", adminAuth, updateTenantController);

router.post(
    "/:tenantId/api-key",
    adminAuth,
    generateTenantApiKeyController 
);

module.exports = router;