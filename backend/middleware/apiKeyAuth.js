const { getDB } = require("../config/db");
const { hashApiKey } = require("../utils/apiKeyUtils");

const apiKeyAuth = async (req, res, next) => {
    try {
        const apiKey = req.headers["x-api-key"];

        if (!apiKey || typeof apiKey !== "string") {
            return res.status(401).json({
                message: "API key is required"
            });
        }

        const apiKeyHash = hashApiKey(apiKey);

        const db = getDB();

        const tenant = await db.collection("tenants").findOne({
            apiKeyHash,
            status: "active"
        });

        if (!tenant) {
            return res.status(401).json({
                message: "Invalid API key or inactive tenant"
            });
        }

        req.tenant = {
            _id: tenant._id,
            name: tenant.name,
            slug: tenant.slug
        };

        next();

    } catch (error) {
        console.error("API authentication failed:", error.message);

        return res.status(500).json({
            message: "Authentication service error"
        });
    }
};

module.exports = apiKeyAuth;