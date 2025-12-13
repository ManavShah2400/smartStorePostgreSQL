const pool = require('../db');
const crypto = require('crypto');
const sendEmail = require('../utlis/sendEmail');
const bcrypt = require('bcrypt');

function generateTempPassword() {
    return crypto.randomBytes(6).toString('hex');
}

const createStaff = async (req, res) => {
    try {
        const { name, email, phone, role, storeId } = req.body;

        if (!name || !email || !phone || !role) {
            return res.status(400).json({ message: "Missing required fields", success: false });
        }
        if (!storeId) return res.status(400).json({ message: "Invalid Store id", success: false });

        const store = await pool.query(
            `SELECT * FROM stores WHERE id = $1`,
            [storeId]
        );

        if (store.rowCount === 0) return res.status(404).json({ message: "Store not found", success: false });

        //Check if staff exists
        const { rows: staff } = await pool.query(
            `SELECT u.*
            FROM users u
            JOIN user_stores us ON us.user_id = u.id
            WHERE u.email = $1
                AND us.store_id = $2
                AND us.status = 'active'`,
            [email, storeId]
        )
        console.log('Staff', staff);
        if (staff.length !== 0) {
            return res.status(400).json({ message: "User already exists and assign to store", success: false });
        }
        const tempPassword = generateTempPassword();
        // Hash the password
        const hashedPassword = await bcrypt.hash(tempPassword, 10);

        const staffResult = await pool.query(
            `INSERT INTO users (name, email, password, phone, role)
            VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [name, email, hashedPassword, phone, role]
        );
        const user_id = staffResult.rows[0].id;
        await pool.query(
            `INSERT INTO user_stores (user_id, store_id, role_in_store, status) 
            VALUES ($1, $2, $3, $4)`,
            [user_id, storeId, role, 'active']
        )
        await sendEmail(email,
            `Thank you for joining our team.`, `Your temporary password is ${tempPassword}`);

        res.status(200).json({ message: "Staff added succesfully", success: true });
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const getStaff = async (req, res) => {
    try {
        const { storeId } = req.params;

        if (!storeId) return res.status(400).json({ message: "Invalid store id", success: false });

        const { rows: staffResult } = await pool.query(
            `SELECT u.* FROM users u JOIN user_stores us ON us.user_id = u.id WHERE us.store_id = $1`,
            [storeId]
        );
        if (!staffResult) return res.status(404).json({ message: "Staff not found", success: false });

        res.status(200).json({ message: "Staf list fetch successfully", success: true, data: staffResult });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editStaff = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;

    try {
        if (!storeId || !id)
            return res.status(400).json({ message: "Missing storeId or staff id", success: false });
        if (!updateData || Object.keys(updateData).length === 0)
            return res.status(400).json({ message: "No fields provided to update", success: false });

        const allowedColumns = ['name', 'email', 'phone', 'role', 'status'];
        const setClauses = [];
        const values = [];
        let index = 1;

        for (const [key, value] of Object.entries(updateData)) {
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
            if (allowedColumns.includes(column)) {
                setClauses.push(`${column} = $${index}`);
                values.push(value);
                index++;
            }
        }

        if (setClauses.length > 0) {
            setClauses.push(`updated_at = NOW()`);
            await pool.query(
                `UPDATE users SET ${setClauses.join(", ")} WHERE id = $${index}`,
                [...values, id]
            );
        }

        // Update store-specific fields
        const storeAllowed = ['role_in_store', 'status'];
        const storeSet = [];
        const storeValues = [];
        let idx = 1;

        for (const [key, value] of Object.entries(updateData)) {
            const column = key.replace(/[A-Z]/g, m => `_${m.toLowerCase()}`);
            if (storeAllowed.includes(column)) {
                storeSet.push(`${column} = $${idx}`);
                storeValues.push(value);
                idx++;
            }
        }

        if (storeSet.length > 0) {
            await pool.query(
                `UPDATE user_stores
                 SET ${storeSet.join(", ")}
                 WHERE user_id = $${idx} AND store_id = $${idx + 1}`,
                [...storeValues, id, storeId]
            );
        }

        res.status(200).json({ message: "Staff updated successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
};

const deleteStaff = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid store id or staff id", success: false });
        const deleteStaff = await pool.query(
            `DELETE FROM users WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );
        if (deleteStaff.rowCount === 0) return res.status(400).json({ message: "Staff not found", success: false });
        res.status(200).json({ message: "Staff deleted successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message })
    }
}

const removeStaff = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });
        const deleteStaff = await pool.query(
            `UPDATE user_stores SET status = $3 WHERE store_id = $1 AND user_id = $2`,
            [storeId, id, 'deactive']
        );
        if (deleteStaff.rowCount === 0) return res.status(404).json({ message: "Staff not found", success: false });
        res.status(200).json({ message: "Staff De-actived successfully", success: true });
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

module.exports = {
    createStaff,
    editStaff,
    getStaff,
    deleteStaff,
    removeStaff
}