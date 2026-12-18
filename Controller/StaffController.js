const pool = require('../db');
const crypto = require('crypto');
const sendEmail = require('../utlis/sendEmail');
const bcrypt = require('bcrypt');

function generateTempPassword() {
    return crypto.randomBytes(6).toString('hex');
}

// Staff are looked up through their membership, so a store can only touch its own people.
const findStaffInStore = async (storeId, id) => {
    const { rows } = await pool.query(
        `SELECT u.id, u.email, u.role, us.role_in_store
         FROM users u JOIN user_stores us ON us.user_id = u.id
         WHERE us.store_id = $1 AND u.id = $2`,
        [storeId, id]
    );
    return rows[0];
};

const isOwner = (staff) => staff.role === 'Owner' || staff.role_in_store === 'Owner';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9]{10}$/;
// Returns an error message for a bad email or phone, or null when they are fine
const contactError = ({ email, phone }) => {
    if (email !== undefined && !EMAIL_RE.test(String(email).trim())) return "Enter a valid email address";
    if (phone !== undefined && !PHONE_RE.test(String(phone).trim())) return "Phone number must be exactly 10 digits";
    return null;
};

const createStaff = async (req, res) => {
    const { name, phone, role, storeId } = req.body;
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!name || !email || !phone || !role) {
        return res.status(400).json({ message: "Missing required fields", success: false });
    }
    const badContact = contactError({ email, phone });
    if (badContact) return res.status(400).json({ message: badContact, success: false });
    if (!['Owner', 'Manager', 'Employee'].includes(role)) {
        return res.status(400).json({ message: "Invalid role", success: false });
    }
    if (role === 'Owner' && (req.storeRole || req.user.role) !== 'Owner') {
        return res.status(403).json({ message: "Only an owner can add another owner", success: false });
    }

    let client;
    try {
        client = await pool.connect();
        await client.query('BEGIN');

        const { rows: existing } = await client.query(
            `SELECT u.id, us.status
             FROM users u
             LEFT JOIN user_stores us ON us.user_id = u.id AND us.store_id = $2
             WHERE LOWER(u.email) = $1`,
            [email, storeId]
        );
        if (existing[0]?.status === 'active') {
            await client.query('ROLLBACK');
            return res.status(400).json({ message: "User already exists and assign to store", success: false });
        }

        let userId = existing[0]?.id;
        let emailText = 'You have been added to a new store. Log in with your existing password.';

        if (!userId) {
            const tempPassword = generateTempPassword();
            const hashedPassword = await bcrypt.hash(tempPassword, 10);
            const { rows } = await client.query(
                `INSERT INTO users (name, email, password, phone, role)
                VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                [name, email, hashedPassword, phone, role]
            );
            userId = rows[0].id;
            emailText = `Your temporary password is ${tempPassword}`;
        }

        // Someone who already has an account keeps their own details; only the membership changes
        await client.query(
            `INSERT INTO user_stores (user_id, store_id, role_in_store, status)
            VALUES ($1, $2, $3, 'active')
            ON CONFLICT (user_id, store_id)
            DO UPDATE SET role_in_store = EXCLUDED.role_in_store, status = 'active'`,
            [userId, storeId, role]
        );

        // Before COMMIT: if the email fails, nobody is left with a password they never received
        await sendEmail(email, `Thank you for joining our team.`, emailText);
        await client.query('COMMIT');

        res.status(200).json({ message: "Staff added succesfully", success: true });
    } catch (err) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.log("Error: ", err.message);
        if (err.code === 'EMAIL_FAILED') {
            return res.status(502).json({ message: "The welcome email could not be sent, so the staff member was not added.", success: false });
        }
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    } finally {
        if (client) client.release();
    }
}

const getStaff = async (req, res) => {
    try {
        const { storeId } = req.params;

        if (!storeId) return res.status(400).json({ message: "Invalid store id", success: false });

        const { rows: staffResult } = await pool.query(
            `SELECT u.id, u.name, u.email, u.phone, u.role, u.created_at, u.updated_at, us.role_in_store, us.status
             FROM users u JOIN user_stores us ON us.user_id = u.id
             WHERE us.store_id = $1
             ORDER BY u.name`,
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

        const staff = await findStaffInStore(storeId, id);
        if (!staff) return res.status(404).json({ message: "Staff not found", success: false });

        const isSelf = String(id) === String(req.user.id);
        // Employees may only edit their own profile
        if (!isSelf && !['Owner', 'Manager'].includes(req.storeRole)) {
            return res.status(403).json({ message: "Access denied", success: false });
        }
        const badContact = contactError(updateData);
        if (badContact) return res.status(400).json({ message: badContact, success: false });
        if (updateData.email) updateData.email = String(updateData.email).trim().toLowerCase();
        if (isOwner(staff) && !isSelf) {
            return res.status(403).json({ message: "You cannot edit an owner", success: false });
        }
        if ([updateData.role, updateData.role_in_store, updateData.roleInStore].includes('Owner')
            && (req.storeRole || req.user.role) !== 'Owner') {
            return res.status(403).json({ message: "Only an owner can make someone an owner", success: false });
        }
        // The email is the login: changing someone else's would let you reset their password
        if (updateData.email && updateData.email !== staff.email && !isSelf) {
            return res.status(403).json({ message: "Only the staff member can change their own email", success: false });
        }

        // status belongs to user_stores and is handled below
        const allowedColumns = ['name', 'email', 'phone', 'role'];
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
        const staff = await findStaffInStore(storeId, id);
        if (!staff) return res.status(404).json({ message: "Staff not found", success: false });
        if (isOwner(staff)) return res.status(403).json({ message: "You cannot remove an owner", success: false });

        // Remove them from this store only. Deleting the user would also delete their
        // shifts, tasks and payroll records in every store.
        await pool.query(
            `DELETE FROM user_stores WHERE user_id = $1 AND store_id = $2`,
            [id, storeId]
        );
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
        const staff = await findStaffInStore(storeId, id);
        if (!staff) return res.status(404).json({ message: "Staff not found", success: false });
        if (isOwner(staff)) return res.status(403).json({ message: "You cannot remove an owner", success: false });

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