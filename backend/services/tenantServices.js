const { getDB } = require("../config/db");
const { createTenantDocument } = require("../models/tenant");
const { ObjectId } = require("mongodb");

const getTenantById = async (id) => {
    const db = getDB();

    const tenant = await db.collection("tenants").findOne({
        _id: new ObjectId(id)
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
                .find({})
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
                updateAt: new Date()
            }
        }
    );

    const updatedTenant = await db.collection("tenants").findOne({
        _id: new ObjectId(id)
    });

    return updatedTenant;
};

module.exports = { 
    createTenant,
    getAllTenants,
    getTenantById,
    updateTenant
};