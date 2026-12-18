const pool = require('../db');
const { MODULES, BUSINESS_TYPES, businessTypeFor, resolveModules, defaultModulesFor, cleanModules } = require('../utlis/modules');

const createStore = async (req, res) => {
    try {
        const { ownerId, business_type, business_name, address, city, state, zipcode, phone, modules } = req.body;

        //Check for missing value
        if (!ownerId || !business_type || !business_name) {
            return res.status(400).json({ message: "Business Name and Business Type is missing", success: false });
        }

        if (String(ownerId) !== String(req.user.id)) {
            return res.status(403).json({ message: "You can only create stores for yourself", success: false });
        }

        //Validate Owner
        const owner = await pool.query("SELECT id FROM users WHERE id=$1 AND role = 'Owner'", [ownerId]);

        if (owner.rowCount === 0) {
            return res.status(400).json({ message: "Owner not found", success: false });
        }

        // Modules: what the owner picked, else the usual set for this kind of business
        let storeModules = defaultModulesFor(business_type);
        if (modules !== undefined) {
            storeModules = cleanModules(modules);
            if (!storeModules) return res.status(400).json({ message: "Unknown module in the list", success: false });
        }

        //insert store into table
        const storeResult = await pool.query(
            `INSERT INTO stores (business_type, business_name, address, city, state, zipcode, phone, modules)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
            RETURNING id`,
            [business_type, business_name, address, city, state, zipcode, phone, JSON.stringify(storeModules)]
        );
        const storeId = storeResult.rows[0].id;

        //create relation in joint table
        await pool.query(`INSERT INTO user_stores (user_id, store_id, role_in_store, status) 
            VALUES ($1, $2, $3, $4)`,
            [ownerId, storeId, 'Owner', 'active']);

        res.status(201).json({
            message: "Store created successfully",
            success: true,
            storeId
        });
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message })
    }
}

const updateStore = async (req, res) => {
    const { id } = req.params;
    const updateData = req.body;
    try {
        // const { business_type, business_name, address, city, state, zipcode, phone } = req.body;
        //Check id
        if (!id) return res.status(400).json({ message: "Store Id not found", success: false });
        if (!Object.keys(updateData).length) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['business_type', 'business_name', 'address', 'city', 'state', 'zipcode', 'phone'];
        const setClauses = [];
        const values = [];
        let index = 1;

        // Modules are a list, stored as JSON
        if (updateData.modules !== undefined) {
            const storeModules = cleanModules(updateData.modules);
            if (!storeModules) return res.status(400).json({ message: "Unknown module in the list", success: false });
            setClauses.push(`modules = $${index}`);
            values.push(JSON.stringify(storeModules));
            index++;
        }

        for (const [key, value] of Object.entries(updateData)) {
            // Map camelCase frontend fields to snake_case DB columns if needed
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

            if (allowedColumns.includes(column)) {
                if (['business_name', 'business_type'].includes(column) && !value) {
                    return res.status(400).json({ message: "Business Name and Business Type cannot be empty", success: false });
                }
                setClauses.push(`${column} = $${index}`);
                values.push(value);
                index++;
            }
        }
        if (!setClauses.length) {
            return res.status(400).json({ message: "No valid fields to update", success: false });
        }

        // Always update updated_at timestamp
        setClauses.push(`updated_at = NOW()`);

        // Add id and storeId for WHERE clause
        values.push(id);

        const query = `
            UPDATE stores
            SET ${setClauses.join(', ')}
            WHERE id = $${index}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Item not found", success: false });
        }

        res.status(200).json({ message: "Store updated successfully", success: true, data: { ...rows[0], modules: resolveModules(rows[0]) } });
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal Server Error", error: err.message, success: false });
    }
}

const getStoreDetails = async (req, res) => {
    const { ownerId } = req.params;
    try {
        if (!ownerId) return res.status(400).json({ message: "Owner Id missing", success: false });
        if (String(ownerId) !== String(req.user.id)) {
            return res.status(403).json({ message: "Access denied", success: false });
        }

        const { rows: store } = await pool.query(
            `SELECT s.* FROM stores s JOIN user_stores us on s.id = us.store_id WHERE us.user_id = $1 AND us.status = 'active'`,
            [ownerId]
        );
        if (store.length === 0) return res.status(404).json({ message: "Store not found", success: false });

        res.status(200).json({ message: "Store fetch successfully", success: true, data: store });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message });
    }
}

const getStoreById = async (req, res) => {
    const { id } = req.params;
    try {
        if (!id) return res.status(400).json({ message: "Store Id is missing", success: false });

        const { rows: storeById } = await pool.query(
            `SELECT * FROM stores WHERE id = $1`,
            [id]
        );

        if (storeById.length === 0) {
            return res.status(404).json({ message: "Store not found", success: false });
        }

        res.status(200).json({ message: "Store fetch successfully", success: true, data: storeById });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message });
    }
}

// Business type and switched-on modules of one store. Every member can read it,
// since menus for employees depend on it too.
const getStoreSetup = async (req, res) => {
    const { storeId } = req.params;
    try {
        const { rows } = await pool.query(`SELECT id, business_name, business_type, modules FROM stores WHERE id = $1`, [storeId]);
        if (!rows.length) return res.status(404).json({ message: "Store not found", success: false });
        const store = rows[0];
        res.status(200).json({
            success: true,
            data: {
                storeId: store.id,
                businessName: store.business_name,
                businessType: store.business_type,
                // Closest listed type, so older free-text types like "Gas Station" still match a card
                businessTypeKey: businessTypeFor(store.business_type)?.key || null,
                modules: resolveModules(store),
                modulesChosen: Array.isArray(store.modules)
            }
        });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal Server Error", success: false });
    }
}

// The list of business types and modules, for the setup screens
const getCatalog = (req, res) => {
    res.status(200).json({ success: true, data: { businessTypes: BUSINESS_TYPES, modules: MODULES } });
}

module.exports = {
    getStoreSetup,
    getCatalog,
    createStore,
    updateStore,
    getStoreDetails,
    getStoreById
}