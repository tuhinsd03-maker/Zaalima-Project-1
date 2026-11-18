const express = require("express");
const { registerTenant, getAllTenants, getTenantById, updateTenantController } = require("../controllers/tenantController");

const router = express.Router();

const adminAuth = require("../middleware/adminAuth");

const {
    generateTenantApiKeyController
} = require("../controllers/apiKeyController");

router.post("/register", registerTenant);

router.get("/", getAllTenants);

router.get("/:id", getTenantById);

router.put("/:id", updateTenantController);

router.post(
    "/:tenantId/api-key",
    adminAuth,
    generateTenantApiKeyController 
);

module.exports = router;