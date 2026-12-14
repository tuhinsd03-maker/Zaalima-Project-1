const { 
    createTenant, 
    getAllTenants: getAllTenantsService,
    getTenantById: getTenantByIdService,
    updateTenant: updateTenantService } = require("../services/tenantServices");

const { ObjectId } = require("mongodb");    

const registerTenant = async (req, res) => {
    try{
        const { name, slug } = req.body;

        const tenant = await createTenant({ name, slug });

        res.status(201).json({
            message: "Tenant registered successfully", tenant 
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "This tenant slug already exists"
            });
        }

        res.status(400).json({
            message: error.message
        });
    }
};

const getAllTenants =  async (req, res) => {
    try{
        const tenants = await getAllTenantsService();

        res.status(200).json({
            message: "Tenants retrieved successfully",
            count: tenants.length, tenants 
        });
    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve tenants", error: error.message 
        });
    }
};

const getTenantById = async (req, res) => {
    try{
        const { id } = req.params;

        if(!ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid tenant ID"
            });
        }

        const tenant = await getTenantByIdService(id);

        if (!tenant) {
            return res.status(404).json({
                message: "Tenant not found"
            });
        }

        res.status(200).json({
            message: "Tenant retrieved successfully", tenant 
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve tenant", error: error.message 
        });
    }
};

const updateTenantController = async (req, res) => {
    try {
        const { id } = req.params;

        if (!ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid tenant ID"
            });
        }

        const allowedFields = ["name", "plan", "status", "quotas"];

        const updateData = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updateData[field] = req.body[field];
            }
        }

        if (Object.keys(updateData).length === 0) {
            return res.status(400).json({
                message: "No valid fields provided for update"
            });
        }

        if (
            ("name" in updateData &&
                (typeof updateData.name !== "string" ||
                 !updateData.name.trim())) ||
            ("plan" in updateData &&
                (typeof updateData.plan !== "string" ||
                 !updateData.plan.trim())) ||
            ("status" in updateData &&
                (typeof updateData.status !== "string" ||
                 !updateData.status.trim())
            )
        ) {
            return res.status(400).json({
                message: "Name, plan and status must be non-empty strings"
            });
        }

        if (updateData.quotas !== undefined) {
            const quotaFields = ["maxWorkflows", "maxDailyExecutions", "maxConcurrentExecutions"];
            if (!updateData.quotas || typeof updateData.quotas !== "object" || Array.isArray(updateData.quotas) ||
                Object.keys(updateData.quotas).some(field => !quotaFields.includes(field)) ||
                Object.values(updateData.quotas).some(value => !Number.isSafeInteger(value) || value < 1)) {
                return res.status(400).json({
                    message: "quotas must contain positive integer limits for maxWorkflows, maxDailyExecutions, or maxConcurrentExecutions"
                });
            }
        }

        if (updateData.name !== undefined) {
            updateData.name = updateData.name.trim();
        }

        if (updateData.plan !== undefined) {
            updateData.plan = updateData.plan.trim();
        }

        if (updateData.status !== undefined) {
            updateData.status = updateData.status.trim();
        }

        const updatedTenant = await updateTenantService(id, updateData);

        if (!updatedTenant) {
            return res.status(404).json({
                message: "Tenant not found"
            });
        }

        res.status(200).json({
            message: "Tenant updated successfully",
            tenant: updatedTenant
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to update tenant",
            error: error.message
        });
    }
};

module.exports = { registerTenant, getAllTenants, getTenantById, updateTenantController };
