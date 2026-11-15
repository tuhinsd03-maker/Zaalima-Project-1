const express = require("express");
const { registerTenant, getAllTenants, getTenantById, updateTenantController } = require("../controllers/tenantController");

const router = express.Router();

router.post("/register", registerTenant);

router.get("/", getAllTenants);

router.get("/:id", getTenantById);

router.put("/:id", updateTenantController);

module.exports = router;