const { getDB } = require("../config/db");
const { createTenantDocument } = require("../models/tenant");
const { ObjectId } = require("mongodb");
const { generateApiKey, hashApiKey } = 
require("../utils/apiKeyUtils");

const getTenantById = async (id) => {
    const db = getDB();

    const tenant = await db.collection("tenants").findOne({
        _id: new ObjectId(id)},
        { projection: { apiKeyHash: 0 }
    });

    return tenant;
};

const createTenant = async (tenantData) => {
    const db = getDB();

    const tenant = createTenantDocument(tenantData);

    const result = await db.collection("tenants").insertOne(tenant);

    return {
        ...tenant, 
        _id: result.insertedId
    };
};

const getAllTenants = async () => {
        const db = getDB();

        const tenants = await 
        db.collection("tenants")
                .find({}, {
                    projection: { apiKeyHash: 0 }
                })
                .sort({ createdAt: -1 })
                .toArray();
            
            return tenants;
};

const updateTenant = async (id, updateData) => {
    const db = getDB();

    await db.collection("tenants").updateOne(
        { _id: new ObjectId(id) },
        {
            $set: {
                ...updateData,
                updatedAt: new Date()
            }
        }
    );

    const updatedTenant = await db.collection("tenants").findOne(
        { _id: new ObjectId(id) },
        { projection: { apiKeyHash: 0 } }
    );

    return updatedTenant;
};

const generateTenantApiKey = async (tenantId) =>
{
    const db = getDB();

    if (!ObjectId.isValid(tenantId)) {
        throw new Error("Invalid tenant ID");
    }

    const apiKey = generateApiKey();
    const apiKeyHash = hashApiKey(apiKey);

    const result = await
    db.collection("tenants").updateOne(
        { _id: new ObjectId(tenantId) },
        {
            $set: {
                apiKeyHash, updatedAt: new Date()
            }
        }
    );

    if (result.matchedCount === 0) {
        throw new Error("Tenant not found");
    }

    return {
        tenantId, apiKey
    };
};

module.exports = { 
    createTenant,
    getAllTenants,
    getTenantById,
    updateTenant,
    generateTenantApiKey
};
