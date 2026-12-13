const pool = require('../db');

const createStore = async (req, res) => {
    try {
        const { ownerId, business_type, business_name, address, city, state, zipcode, phone } = req.body;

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

        //insert store into table
        const storeResult = await pool.query(
            `INSERT INTO stores (business_type, business_name, address, city, state, zipcode, phone)
            VALUES ($1,$2,$3,$4,$5,$6,$7)
            RETURNING id`,
            [business_type, business_name, address, city, state, zipcode, phone]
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

        res.status(200).json({ message: "Item updated successfully", success: true, data: rows[0] });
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

module.exports = {
    createStore,
    updateStore,
    getStoreDetails,
    getStoreById
}