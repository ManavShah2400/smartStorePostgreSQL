const pool = require('../db');

const createScedhule = async (req, res) => {
    const { userId, storeId, role_in_store, shift_date, start_time, end_time, notes } = req.body;
    try {
        if (!storeId || !userId) return res.status(400).json({ message: "Invalid Store Id or User Id", success: false });

        const { rows: staffResult } = await pool.query(
            `INSERT INTO schedules (user_id, store_id, role_in_store, shift_date, start_time, end_time, notes)
            VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [userId, storeId, role_in_store, shift_date, start_time, end_time, notes]
        );
        if (staffResult.length !== 0) return res.status(400).json({ message: "Error in creating staff", success: false });

        res.status(200).json({ message: "Shift added succesfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const getSchedule = async (req, res) => {
    const { storeId } = req.params;
    try {
        if (!storeId) return res.status(400).json({ message: "Invalid Store Id", success: false });

        const { rows: scheduleResult } = await pool.query(
            `SELECT s.*, u.name, u.role
             FROM schedules s JOIN users u ON u.id = s.user_id
             WHERE s.store_id = $1
             ORDER BY s.shift_date, s.start_time`,
            [storeId]
        );

        if (scheduleResult.length === 0) return res.status(400).json({ message: "No schedule found", success: false });

        res.status(200).json({ message: "Schedule fetch successfully", success: true, data: scheduleResult });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editSchedule = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });
        if (!updateData || Object.keys(updateData).length === 0) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['shift_date', 'start_time', 'end_time', 'notes', 'status'];
        const setClauses = [];
        const values = [];
        let index = 1;
        for (const [key, value] of Object.entries(updateData)) {
            // Map camelCase frontend fields to snake_case DB columns if needed
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

            if (allowedColumns.includes(column)) {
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
        values.push(id, storeId);

        const query = `
            UPDATE schedules
            SET ${setClauses.join(', ')}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Schedule not found", success: false });
        }

        res.status(200).json({ message: "Schedule updated successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const deleteSchedule = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store id or id", success: false });

        const deleteResult = await pool.query(
            `DELETE FROM schedules WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );

        if (deleteResult.rowCount === 0) return res.status(400).json({ message: "Schedule not found", success: false });

        res.status(200).json({ message: "Schedule deleted successfully", success: true });

    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

module.exports = {
    createScedhule,
    editSchedule,
    getSchedule,
    deleteSchedule
}