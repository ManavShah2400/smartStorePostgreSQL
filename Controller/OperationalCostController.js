const pool = require('../db');

const addOperatingCost = async (req, res) => {
    const { storeId } = req.params;
    const { date, category, amount, description, staff_id } = req.body;
    try {
        if (!storeId) return res.status(400).json({ message: "Invlaid Store Id", success: false });
        if (!date || !category || !amount) {
            return res.status(400).json({ message: "Missing required fields", success: false });
        }

        if (typeof amount !== 'number' || amount <= 0) {
            return res.status(400).json({ message: "Amount must be a positive number", success: false });
        }

        await pool.query(
            `INSERT INTO "operationalCost" (store_id, date, category, amount, description, staff_id)
            VALUES ($1, $2, $3, $4, $5, $6)`,
            [storeId, date, category, amount, description, staff_id]
        );

        res.status(200).json({ message: "Operating Cost added successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const getOperatingCost = async (req, res) => {
    const { storeId, monthYear } = req.params;
    try {
        if (!monthYear || typeof monthYear !== 'string') return res.status(400).json({
            message: 'Invalid Month Year',
            success: false
        });
        if (!storeId) return res.status(404).json({ message: "Invalid Store Id", success: false });
        const parsedDate = new Date(`${monthYear} 1`);
        if (isNaN(parsedDate)) {
            return res.status(400).json({ error: 'Invalid monthYear format' });
        }

        // Get first day of month and start of next month
        const startDate = new Date(parsedDate.getFullYear(), parsedDate.getMonth(), 1);
        const endDate = new Date(parsedDate.getFullYear(), parsedDate.getMonth() + 1, 1);

        const { rows: result } = await pool.query(
            `SELECT * FROM "operationalCost" WHERE store_id = $1 AND date >= $2 AND date < $3`,
            [storeId, startDate, endDate]
        );

        const { rows: total_amount } = await pool.query(
            `SELECT SUM(amount) AS total_month_cost FROM "operationalCost" 
            WHERE store_id = $1 AND date >= $2 AND date < $3`,
            [storeId, startDate, endDate]
        );

        if (result.length === 0) return res.status(400).json({ message: "No Operating cost found", success: false });

        res.status(200).json({
            message: "Operating Cost fetch successfully",
            success: true,
            data: result,
            total_amount: total_amount[0].total_month_cost || 0
        })
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editOperatingCost = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });
        if (!updateData || Object.keys(updateData).length === 0) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['date', 'category', 'description', 'staff_id', 'amount'];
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
            UPDATE "operationalCost"
            SET ${setClauses.join(', ')}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Operational Cost not found", success: false });
        }

        res.status(200).json({ message: "Operational Cost updated successfully", success: true});
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const deleteOperatingCost = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });

        const deleteResult = await pool.query(
            `DELETE FROM "operationalCost" WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );

        if (deleteResult.rowCount === 0)
            return res.status(404).json({ message: "Operating Cost not found", success: false });

        res.status(200).json({ message: "Operational cost deleted successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

module.exports = {
    addOperatingCost,
    getOperatingCost,
    editOperatingCost,
    deleteOperatingCost
}