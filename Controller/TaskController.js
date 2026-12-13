const pool = require('../db');

const createTask = async (req, res) => {
    const { storeId } = req.params;
    const { title, description, assignedTo, assignedBy, dueDate, priority, note } = req.body;
    try {
        if (!storeId || !assignedBy) {
            return res.status(400).json({ message: "Invlaid Store Id or User id", success: false });
        }
        let is_personal = false;
        if (assignedBy === assignedTo) is_personal = true;
        const taskResult = await pool.query(
            `INSERT INTO tasks (store_id, title, description, "assignedTo", "assignedBy", "dueDate", status, priority, note,
             is_personal) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [storeId, title, description, assignedTo, assignedBy, dueDate, 'Pending', priority, note, is_personal]
        );

        if (taskResult.rowCount === 0) return res.status(400).json({ message: "Task not added", success: false })

        res.status(200).json({ message: "Task added successfully", success: true })
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const getTask = async (req, res) => {
    const { storeId } = req.params;
    try {
        if (!storeId) return res.status(400).json({ message: "Invalid Store id", success: false });

        const { rows: taskResult } = await pool.query(
            `SELECT t.*, u.name AS assigned_to_name
             FROM tasks t LEFT JOIN users u ON u.id = t."assignedTo"
             WHERE t.store_id = $1
             ORDER BY t.id`,
            [storeId]
        );

        if (taskResult.length === 0) return res.status(400).json({ message: "Task not found", success: false });

        res.status(200).json({ message: "Tasks fetch successfully", success: true, data: taskResult });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editTask = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store id or Id", success: false });
        if (!updateData || Object.keys(updateData).length === 0) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['title', 'description', 'assignedTo', 'dueDate', 'status', 'priority', 'note'];
        const setClauses = [];
        const values = [];
        let index = 1;
        for (const [key, value] of Object.entries(updateData)) {
            // These columns are camelCase in the DB, so use them as they are, quoted
            if (allowedColumns.includes(key)) {
                setClauses.push(`"${key}" = $${index}`);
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
            UPDATE tasks
            SET ${setClauses.join(', ')}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Task not found", success: false });
        }

        res.status(200).json({ message: "Task updated successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const deleteTask = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store id or Id", success: false });

        const deleteResult = await pool.query(
            `DELETE FROM tasks WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );

        if (deleteResult.rowCount === 0) return res.status(400).json({ message: "Task not found", success: false });

        res.status(200).json({ message: "Task deleted succesfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const filterTask = async (req, res) => {
    const { storeId } = req.params;
    const { title, description, status, assignedTo } = req.query;
    try {
        if (!storeId) return res.status(400).json({ message: "Invalid Store id", success: false });

        let query = `
            SELECT t.*, u.name AS assigned_to_name
            FROM tasks t
            LEFT JOIN users u ON t."assignedTo" = u.id
            WHERE t.store_id = $1
            `;
        const values = [storeId];
        let index = 2;

        if (title) {
            query += ` AND t.title ILIKE $${index}`;
            values.push(`%${title}%`);
            index++;
        }

        if (description) {
            query += ` AND t.description ILIKE $${index}`;
            values.push(`%${description}%`);
            index++;
        }

        if (status) {
            query += ` AND t.status ILIKE $${index}`;
            values.push(`%${status}%`);
            index++;
        }

        if (assignedTo) {
            // IMPORTANT: filter on the user’s name, NOT the FK integer
            query += ` AND u.name ILIKE $${index}`;
            values.push(`%${assignedTo}%`);
            index++;
        }
        const { rows } = await pool.query(query, values);

        if (rows.length === 0) {
            return res.status(404).json({ message: "No tasks found", success: false });
        }

        res.status(200).json({
            message: "Filtered tasks fetched successfully",
            success: true,
            data: rows,
            length: rows.length
        });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const searchTask = async (req, res) => {
    const { query } = req.query;
    const { storeId } = req.params;
    try {
        if (!storeId) return res.status(400).json({ message: "Invalid Store Id", success: false });
        let sql = `SELECT t.*, u.name AS assigned_to_name
            FROM tasks t LEFT JOIN users u ON u.id = t."assignedTo"
            WHERE t.store_id = $1`;
        const values = [storeId];
        let index = 2;

        if (query) {
            sql += ` AND (
                t.title ILIKE $${index} OR
                t.description ILIKE $${index} OR
                t.note ILIKE $${index} OR
                t.status ILIKE $${index}
            )`;
            values.push(`%${query}%`);
        }

        const { rows } = await pool.query(sql, values);

        if (rows.length === 0) {
            return res.status(404).json({ message: "Task not found", success: false });
        }

        res.status(200).json({
            message: query ? "Search results fetched successfully" : "Query missing! Fetching all Task",
            success: true,
            data: rows
        });

    } catch (err) {
        console.error("Error searching inventory:", err);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

module.exports = {
    createTask,
    editTask,
    getTask,
    deleteTask,
    filterTask,
    searchTask
}