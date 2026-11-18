const {
    generateTenantApiKey 
} = require("../services/tenantServices");

const generateTenantApiKeyController = async (req, res) => {
    try {
        const { tenantId } = req.params;

        const result = await generateTenantApiKey(tenantId);

        res.status(200).json({
            message: "Tenant API key generated successfully",
            tenantId: result.tenantId,
            apiKey: result.apiKey
        });
    } catch (error) {
        const statusCode =
        error.message === "Tenant not found" ? 404 : 400;

        res.status(statusCode).json({
            message: error.message
        });
    }
};

module.exports = {
    generateTenantApiKeyController
};