const { ObjectId } = require("mongodb");

const createTenantDocument = ({ name, slug }) =>
{
    if (!name || !slug) {
        throw new Error("Tenant name and slug are required");
    }

    return {
        _id: new ObjectId(),
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        status: "active",
        plan: "free",
        quotas: {},
        createdAt: new Date(),
        updatedAt: new Date()
    };
};

module.exports = { createTenantDocument };
